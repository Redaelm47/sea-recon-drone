// Le transfert de VideoFrame garde l'image sur le GPU jusqu'au travail d'encodage.
let surface, ctx;
self.onmessage = async ({data:{frame,quality}}) => {
  try {
    const {displayWidth:w,displayHeight:h} = frame;
    if (!surface || surface.width!==w || surface.height!==h) {
      surface = new OffscreenCanvas(w,h);
      ctx = surface.getContext('2d',{alpha:false,willReadFrequently:true});
    }
    ctx.drawImage(frame,0,0);
    const photo = await surface.convertToBlob({type:'image/jpeg',quality});
    const buffer = await photo.arrayBuffer();
    self.postMessage(buffer,[buffer]);
  } catch {
    self.postMessage(null);
  } finally { frame.close(); }
};
