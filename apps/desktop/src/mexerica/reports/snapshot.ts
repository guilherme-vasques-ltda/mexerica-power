// Runs only inside the artifact's opaque frame. Send a copy of what is drawn,
// never a reference to the frame or the app. Print CSS is left intact.
export const REPORT_SNAPSHOT = `
window.addEventListener('message',function(event){
  if(event.source!==parent||event.data!=='mexerica:print'||!event.ports[0])return;
  var port=event.ports[0];
  function snapshot(){
    try{
      var copy=document.documentElement.cloneNode(true);
      var canvases=document.querySelectorAll('canvas');
      copy.querySelectorAll('canvas').forEach(function(node,i){
        var image=document.createElement('img');
        image.src=canvases[i].toDataURL();
        image.className=node.className;
        image.style.cssText=node.style.cssText;
        image.width=canvases[i].clientWidth||node.width;
        node.replaceWith(image);
      });
      var fields=document.querySelectorAll('input,option,textarea');
      copy.querySelectorAll('input,option,textarea').forEach(function(node,i){
        var field=fields[i];
        if(node.tagName==='OPTION')node.toggleAttribute('selected',field.selected);
        else if(node.tagName==='TEXTAREA')node.textContent=field.value;
        else if(field.type==='password'||field.type==='file')node.remove();
        else {node.toggleAttribute('checked',field.checked);node.setAttribute('value',field.value)}
      });
      copy.querySelectorAll('script,meta,base,link,iframe,object,embed,noscript').forEach(function(el){el.remove()});
      if(!copy.querySelector('title')){
        var title=document.createElement('title');
        title.textContent='PDF';
        copy.querySelector('head').appendChild(title);
      }
      port.postMessage(copy.outerHTML);
    }catch(e){port.postMessage(null)}
  }
  document.fonts.ready.then(snapshot);
});`

export function snapshotOf(frame: Window): Promise<string> {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel()
    const timer = setTimeout(() => {
      port1.close()
      reject(new Error('Page did not respond'))
    }, 10_000)

    port1.onmessage = ({ data }) => {
      clearTimeout(timer)
      port1.close()
      if (typeof data === 'string' && data.length && data.length <= 10 * 1024 * 1024) resolve(data)
      else reject(new Error('Invalid print snapshot'))
    }
    // The sandbox has an opaque origin. Only a fixed request and a one-use reply port leave the app.
    // eslint-disable-next-line sonarjs/post-message
    frame.postMessage('mexerica:print', '*', [port2])
  })
}
