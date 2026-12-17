// WebSocket bridge to an external perception / decision pipeline (Python, ROS...).
// Each frame message is binary: [uint32 LE json length][json utf-8][jpeg bytes].
// Commands come back as JSON text messages (see README.md, "Brancher votre pipeline").

export class Bridge {
  constructor(url = 'ws://127.0.0.1:8765') {
    this.url = url;
    this.ws = null;
    this.status = 'off'; // off | connecting | connected
    this.enabled = false;
    // Pas de cadence imposée : une seule capture en vol, rien en attente dans la socket, et la chaîne ne garde que
    // l'image la plus récente. Elle reçoit donc autant d'images qu'elle peut en traiter (27 img/s en 2048 × 1152 sur
    // un MacBook Air M4, au lieu de 10 avec l'ancienne limite). ?ia_fps=5 impose un maximum, comme le Pi.
    this.fps = Infinity;
    this.quality = 0.85;
    this._last = 0;
    this._busy = false;
    this.onCommand = null;
    this.sent = 0;
    this._attente = null;   // mode campagne : réponse « pas » attendue pour l'image envoyée
    // Images envoyées sans réponse « detections » de la chaîne (une par image traitée). Sert à la vue propre à l'IA :
    // on ne la dessine que si la chaîne la traitera, sans plafond, au rythme où elle répond.
    this.enVol = 0;
    this._envoi = 0;
  }

  /**
   * Une image peut partir maintenant. Avec enVolMax, il faut aussi que la chaîne ait répondu aux précédentes
   * (au plus enVolMax en attente : une en cours de traitement, une prête). Une réponse perdue (image illisible,
   * reconnexion) ne bloque pas plus d'une seconde.
   */
  pret(now, enVolMax = Infinity) {
    const ws = this.ws;
    if (this.status !== 'connected' || this._busy || !ws || ws.bufferedAmount > 0) return false;
    if (now - this._last < 1000 / this.fps) return false;
    if (this.enVol >= enVolMax) {
      if (now - this._envoi < 1000) return false;
      this.enVol = 0;
    }
    return true;
  }

  enable(on) {
    const changed = on !== this.enabled;
    this.enabled = on;
    if (changed && this.onStatus) this.onStatus(on);
    if (on) this.connect();
    else if (this.ws) { this.ws.close(); this.ws = null; this.status = 'off'; }
  }

  connect() {
    if (!this.enabled || this.ws) return;
    this.status = 'connecting';
    let ws;
    try { ws = new WebSocket(this.url); } catch { this._retry(); return; }
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => { this.status = 'connected'; this.enVol = 0; };
    ws.onclose = () => {
      this.ws = null; this.status = this.enabled ? 'connecting' : 'off'; this.enVol = 0;
      if (this._attente) { this._attente(false); this._attente = null; }
      this._retry();
    };
    ws.onerror = () => {};
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      if (msg.type === 'pas') { if (this._attente) { this._attente(true); this._attente = null; } return; }
      if (msg.type === 'detections' && ws === this.ws) this.enVol = Math.max(0, this.enVol - 1);
      if (this.onCommand) this.onCommand(msg);
    };
    this.ws = ws;
  }

  _retry() {
    if (!this.enabled) return;
    clearTimeout(this._t);
    this._t = setTimeout(() => this.connect(), 2500);
  }

  /** Mode campagne : attend que la passerelle soit connectée. */
  async attendreConnexion(delaiMs = 60000) {
    const fin = performance.now() + delaiMs;
    while (this.status !== 'connected') {
      if (performance.now() > fin) return false;
      await new Promise((r) => setTimeout(r, 200));
    }
    return true;
  }

  /** Mode campagne : message texte vers la passerelle (début et fin d'épisode, fin de campagne). */
  envoyerTexte(objet) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(objet));
  }

  /** Mode campagne : l'image qui vient d'être dessinée, en JPEG. À appeler juste après le dessin, comme maybeSend. */
  capturer(canvas) {
    return new Promise((resolve) => canvas.toBlob(async (blob) => {
      resolve(blob ? new Uint8Array(await blob.arrayBuffer()) : null);
    }, 'image/jpeg', this.quality));
  }

  /**
   * Mode campagne : envoie une image capturée et sa description. La promesse rendue se résout à la réponse « pas » de
   * la passerelle, qui suit le traitement de l'image par la chaîne et ses commandes. Une seule image à la fois.
   */
  envoyerImage(jpeg, meta, delaiMs = 30000) {
    if (!jpeg || !this.ws || this.ws.readyState !== 1) return Promise.resolve(false);
    const reponse = new Promise((resolve) => {
      const minuterie = setTimeout(() => { if (this._attente) { this._attente = null; resolve(false); } }, delaiMs);
      this._attente = (ok) => { clearTimeout(minuterie); resolve(ok); };
    });
    this.ws.send(this._paquet(meta, jpeg));
    this.sent++;
    return reponse;
  }

  /** [uint32 LE taille du JSON][JSON UTF-8][JPEG] */
  _paquet(meta, jpeg) {
    const json = new TextEncoder().encode(JSON.stringify(meta));
    const buf = new Uint8Array(4 + json.length + jpeg.length);
    new DataView(buf.buffer).setUint32(0, json.length, true);
    buf.set(json, 4);
    buf.set(jpeg, 4 + json.length);
    return buf;
  }

  // Une seule capture en vol. L'image et sa pose restent liées même si le
  // navigateur change de vue ou se reconnecte avant la fin de la compression.
  maybeSend(canvas, now, metaFn) {
    const ws = this.ws;
    if (this.status !== 'connected' || this._busy || !ws || ws.bufferedAmount > 0) return;
    if (now - this._last < 1000 / this.fps) return;
    this._last = now;
    this._busy = true;
    const meta = metaFn();
    const envoyer = jpeg => {
      this._busy = false;
      if (!jpeg || ws !== this.ws || ws.readyState !== 1) return;
      ws.send(this._paquet(meta, jpeg));
      this.sent++;
      this.enVol++;
      this._envoi = performance.now();
    };
    if (!this._compat && typeof VideoFrame !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
      let frame;
      const repli = () => {
        this._compat = true;
        this._encodeur?.terminate();
        this._encodeur = null;
        this._busy = false;
      };
      try {
        this._encodeur ??= new Worker(new URL('./jpeg.worker.js', import.meta.url), {type:'module'});
        this._encodeur.onerror = repli;
        this._encodeur.onmessage = ({data}) => data ? envoyer(new Uint8Array(data)) : repli();
        frame = new VideoFrame(canvas,{timestamp:Math.round(now*1000)});
        this._encodeur.postMessage({frame,quality:this.quality},[frame]);
        return;
      } catch {
        frame?.close();
        repli();
        this._busy = true;
      }
    }
    this.capturer(canvas).then(envoyer,()=>envoyer(null));
  }
}
