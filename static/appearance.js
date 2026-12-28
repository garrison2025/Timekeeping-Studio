(()=>{
  const root=document.documentElement,system=matchMedia('(prefers-color-scheme: dark)');
  let mode='auto';
  try{
    const saved=localStorage.getItem('timekeeping:appearance');
    if(['light','dark'].includes(saved))mode=saved;
  }catch{}
  function sync(){
    const dark=mode==='dark'||mode==='auto'&&system.matches;
    root.dataset.theme=dark?'dark':'light';
    const button=document.getElementById('appearance');
    if(!button)return;
    button.textContent=mode==='auto'?'Auto':dark?'Dark':'Light';
    button.title='Theme: '+mode+'. Switch to '+(mode==='auto'?(dark?'light':'dark'):mode==='dark'?(system.matches?'auto':'light'):(system.matches?'dark':'auto'));
    button.setAttribute('aria-label',button.title);
  }
  sync();
  system.addEventListener('change',sync);
  document.addEventListener('DOMContentLoaded',()=>{
    sync();
    document.getElementById('appearance').onclick=()=>{
      const order=system.matches?['auto','light','dark']:['auto','dark','light'];
      mode=order[(order.indexOf(mode)+1)%3];
      try{
        if(mode==='auto')localStorage.removeItem('timekeeping:appearance');
        else localStorage.setItem('timekeeping:appearance',mode);
      }catch{}
      sync();
    };
  });
})();
