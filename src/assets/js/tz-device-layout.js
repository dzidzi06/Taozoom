(function(){
  'use strict';
  var key='taozoom:device-layout';
  var body=document.body;
  var buttons=[].slice.call(document.querySelectorAll('[data-tz-layout-choice]'));
  if(!body||!buttons.length)return;
  function read(){
    try{
      var value=localStorage.getItem(key);
      return value==='phone'||value==='desktop'?value:'auto';
    }catch(_){return 'auto'}
  }
  function apply(value){
    if(value==='auto')body.removeAttribute('data-tz-layout');
    else body.setAttribute('data-tz-layout',value);
    buttons.forEach(function(button){
      var active=value!=='auto'&&button.getAttribute('data-tz-layout-choice')===value;
      button.setAttribute('aria-pressed',active?'true':'false');
    });
    var label=value==='auto'?'Disposition automatique':value==='phone'?'Mode téléphone activé':'Mode ordinateur activé';
    buttons.forEach(function(button){
      var mode=button.getAttribute('data-tz-layout-choice');
      button.title=(mode==='phone'?'Mode téléphone':'Mode ordinateur')+(value===mode?' · activé':' · sélectionner');
    });
    var group=document.getElementById('tz-layout-toggle');
    if(group)group.setAttribute('aria-label',label);
  }
  var current=read();
  apply(current);
  buttons.forEach(function(button){
    button.addEventListener('click',function(){
      var next=button.getAttribute('data-tz-layout-choice');
      if(current===next)next='auto';
      current=next;
      try{if(next==='auto')localStorage.removeItem(key);else localStorage.setItem(key,next)}catch(_){}
      apply(current);
    });
  });
})();