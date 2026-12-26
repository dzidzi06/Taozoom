(()=>{'use strict';
const KEY='tz-theme';
const button=document.getElementById('tz-theme-toggle');
const meta=document.querySelector('meta[name="theme-color"]');
function apply(theme){
 const light=theme==='light';
 document.documentElement.dataset.theme=light?'light':'dark';
 document.documentElement.style.colorScheme=light?'light':'dark';
 document.body.dataset.theme=light?'light':'dark';
 document.documentElement.style.colorScheme=light?'light':'dark';
 if(button){
  button.textContent=light?'☾ Mode sombre':'☀ Mode clair';
  button.setAttribute('aria-pressed',String(light));
  button.setAttribute('aria-label',light?'Passer en mode sombre':'Passer en mode clair');
 }
 if(meta)meta.content=light?'#f2f5f9':'#090e18';
 window.dispatchEvent(new CustomEvent('tz-theme-changed',{detail:{theme:light?'light':'dark'}}));
 if(window.Chart){
  const fg=light?'#40536a':'#c7d2e3',muted=light?'#64748b':'#91a2b9',grid=light?'#dce4ed':'#34465d';
  try{
   window.Chart.defaults.color=fg;
   Object.values(window.Chart.instances||{}).forEach(chart=>{
    if(!chart||!chart.options)return;
    chart.options.color=fg;
    if(chart.options.plugins?.legend?.labels)chart.options.plugins.legend.labels.color=fg;
    if(chart.options.scales)Object.values(chart.options.scales).forEach(axis=>{
     if(axis?.ticks)axis.ticks.color=muted;
     if(axis?.grid)axis.grid.color=grid;
     if(axis?.title)axis.title.color=fg;
    });
    chart.update('none');
   });
  }catch(_){}
 }
}
let saved='dark';
try{saved=localStorage.getItem(KEY)==='light'?'light':'dark'}catch(_){}
apply(saved);
if(button)button.addEventListener('click',()=>{
 const next=document.body.dataset.theme==='light'?'dark':'light';
 try{localStorage.setItem(KEY,next)}catch(_){}
 apply(next);
});
})();
