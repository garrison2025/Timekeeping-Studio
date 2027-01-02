// Allocate the engine's overtime minutes backwards through paid work in
// each fixed week, then clip those intervals to the two halves of a night.
export function timelineParts(result){
 const remaining=result.weeks.map(w=>({...w,left:w.overtime}));
 const parts=new Map();
 for(const line of [...result.lines].sort((a,b)=>b.start-a.start)){
   if(line.leave||!line.worked)continue;
   const {start,end,meal}=line;
   const spans=[],part={spans,otPart:0,duration:end-start};
   parts.set(line.index,part);
   // An unplaced break is visual only. The engine requires placement
   // whenever it would affect allocation across the workweek boundary.
   const from=line.mealStart??(start+Math.floor(line.worked/2)),to=from+meal;
   if(meal)spans.push({kind:'break-gap',a:from-start,b:to-start,estimated:line.mealStart==null});
   for(const [lo,hi] of meal?[[to,end],[start,from]]:[[start,end]]){
     for(const w of remaining){
       const right=Math.min(hi,w.starts+7*1440);
       const n=Math.min(w.left,right-Math.max(lo,w.starts));
       if(n>0){
         spans.push({kind:'ot-part',a:right-n-start,b:right-start});
         w.left-=n;
         part.otPart+=n;
       }
     }
   }
 }
 return parts;
}

// The illustrated view projects the same card as the detailed editor.
export function mountMorning(read,edit){
 const root=document.getElementById('morning')?.shadowRoot;
 if(root?.querySelector('#twoWeeks'))return (card,result)=>{
   const section=root.querySelector('#twoWeeks');
   section.hidden=!result.valid||!result.totalMinutes||card.rows.length!==14||card.rows.some((r,i)=>r.kind!=='work'||Date.parse(r.date)!==Date.parse(card.start)+i*86400000);
   if(section.hidden)return;
   section.querySelectorAll('.week-card').forEach((pane,k)=>{
     const days=card.rows.slice(7*k,7*k+7);
     const label=(d,options)=>new Date(d.date+'T12:00Z').toLocaleDateString('en-US',{timeZone:'UTC',...options});
     const date=d=>label(d,{month:'short',day:'numeric'});
     pane.querySelector('h3').textContent='Week '+(k+1)+' · '+date(days[0])+' – '+date(days[6]);
     const bars=pane.querySelector('.mini-bars');
     bars.replaceChildren();
     let minutes=0;
     days.forEach((r,j)=>{
       const worked=result.lines.find(l=>l.index===7*k+j)?.worked||0;
       minutes+=worked;
       const bar=document.createElement('div');
       bar.className='mini-bar';
       bar.innerHTML='<span></span><div class="mb-track"><i class="mb-fill"></i></div><span class="mb-val"></span>';
       bar.firstChild.textContent=label(r,{weekday:'short'});
       bar.lastChild.textContent=fmtH(worked);
       const fill=bar.querySelector('i');
       fill.style.width=Math.min(100,worked/14.4)+'%';
       fill.style.background=k?'#c65d21':'#2c7045';
       bars.append(bar);
     });
     pane.querySelector('.wc-hours').textContent=fmtH(minutes)+' worked';
   });
 };
 if(!root?.querySelector('#bench'))return ()=>{};
 const $=(s,r=root)=>r.querySelector(s), $$=(s,r=root)=>Array.from(r.querySelectorAll(s)), id=s=>document.getElementById(s);
 const DAYS=Array.from({length:7},()=>({name:'',short:'',date:'',inn:'',out:'',brk:''}));
  var DAY_COLORS = ["#2c7045","#c65d21","#d99a2b","#2e7d6b","#7a9e43","#b23a2e","#8a8266"];
  var rowsEl = $("#dayRows"), blockEl = $("#blockRows"), rulerEl = $("#weekRuler");
  DAYS.forEach(function(d, i){
    var row = document.createElement("div");
    row.className = "day-row";
    row.innerHTML =
      '<div class="day-row-top"><span class="day-dot"></span>' +
      '<span class="day-name">' + d.name + '</span><span class="day-date">' + d.date + '</span>' +
      '<span class="dur-badge"><b class="t-hm">0:00</b> · <span class="t-dec">0.00h</span></span></div>' +
      '<div class="day-inputs">' +
      '<div><span class="cell-label">Clock in</span><input type="time" class="in" value="' + d.inn + '" aria-label="' + d.name + ' clock in"></div>' +
      '<div><span class="cell-label">Clock out</span><input type="time" class="out" value="' + d.out + '" aria-label="' + d.name + ' clock out"></div>' +
      '<div class="break-wrap"><span class="cell-label">Break</span><input type="number" class="brk" min="0" step="1" value="' + d.brk + '" inputmode="numeric" aria-label="' + d.name + ' unpaid break minutes"><em>min</em></div>' +
      '</div><div class="row-warn" role="alert"></div>';
    rowsEl.appendChild(row);
    $(".day-dot",row).style.background=DAY_COLORS[i];

    var brow = document.createElement("div");
    brow.className = "block-row";
    brow.innerHTML = '<button type="button" class="block-day">' + d.short + '</button><div class="block-track"></div>';
    blockEl.appendChild(brow);

    var rd = document.createElement("div");
    rd.className = "wr-day";
    rd.innerHTML = "<i>" + d.short.charAt(0) + "</i><span>" + d.short.toUpperCase() + "</span>";
    rulerEl.appendChild(rd);
  });
  var rows = $$(".day-row", rowsEl);
  var blockTracks = $$(".block-track", blockEl);
  var rulerDays = $$(".wr-day", rulerEl);

  /* 表盘刻度:270° 量程 = 48h,每 2h 一刻度 */
  (function buildTicks(){
    var g = $("#dialTicks"), ns = "http://www.w3.org/2000/svg";
    for (var h = 0; h <= 48; h += 2){
      var ang = (135 + h / 48 * 270) * Math.PI / 180;
      var major = h % 8 === 0;
      var r1 = major ? 90 : 93, r2 = 97;
      var line = document.createElementNS(ns, "line");
      line.setAttribute("x1", 100 + r1 * Math.cos(ang)); line.setAttribute("y1", 100 + r1 * Math.sin(ang));
      line.setAttribute("x2", 100 + r2 * Math.cos(ang)); line.setAttribute("y2", 100 + r2 * Math.sin(ang));
      line.setAttribute("class", "dial-tick" + (major ? " major" : "") + (h > 40 ? "" : " faint"));
      g.appendChild(line);
    }
  })();
  /* 时间尺刻度 5AM–11PM */
  (function buildScale(){
    var scale = $("#rulerScale");
    [[0,"12a"],[4,"4a"],[8,"8a"],[12,"12p"],[16,"4p"],[20,"8p"],[24,"12a"]].forEach(function(p){
      var s = document.createElement("span");
      s.textContent = p[1];
      s.style.left = (p[0] / 24 * 100) + "%";
      scale.appendChild(s);
    });
  })();
  /* 合计 odometer 滚动数字 */
  var odoEl = $("#odometer");
  function updateOdometer(totalMin){
    var text = (totalMin / 60).toFixed(2) + "h";
    if (odoEl.getAttribute("data-len") !== String(text.length)){
      odoEl.setAttribute("data-len", String(text.length));
      odoEl.innerHTML = text.split("").map(function(ch){
        if (ch >= "0" && ch <= "9"){
          var strip = "";
          for (var n = 0; n <= 9; n++) strip += "<i>" + n + "</i>";
          return '<span class="odo-digit"><span class="odo-strip">' + strip + "</span></span>";
        }
        return "<span>" + ch + "</span>";
      }).join("");
    }
    var digits = $$(".odo-digit .odo-strip", odoEl), di = 0;
    text.split("").forEach(function(ch){
      if (ch >= "0" && ch <= "9"){
        digits[di].style.transform = "translateY(-" + (+ch) + "em)";
        di++;
      }
    });
  }

  function parseTime(v){
    if (!v) return null;
    var p = v.split(":");
    return (+p[0]) * 60 + (+p[1]);
  }
  function fmtHM(min){
    var h = Math.floor(min / 60), m = Math.round(min % 60);
    if (m === 60){ h += 1; m = 0; }
    return h + ":" + (m < 10 ? "0" : "") + m;
  }
  function fmtH(min){ return (min / 60).toFixed(2) + "h"; }
  function fmtMoney(n){ return "$" + n.toLocaleString("en-US", {minimumFractionDigits:2, maximumFractionDigits:2}); }
  function fmtClock(min){
    var h24 = Math.floor(min / 60) % 24, m = Math.round(min % 60);
    var suffix = h24 >= 12 ? "PM" : "AM";
    var h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return h12 + ":" + (m < 10 ? "0" : "") + m + " " + suffix;
  }

  var SCALE_START = 0, SCALE_END = 1440, SCALE_LEN = SCALE_END - SCALE_START;
  function pct(min){ return Math.max(0, Math.min(100, (min - SCALE_START) / SCALE_LEN * 100)); }

  /* ---------- 晨光小镇：插画与班次数据联动 ---------- */
  var sceneDay = -1, lastScene = null;
  function hexRgb(h){
    if (h.charAt(0) === "#") return [parseInt(h.slice(1,3),16), parseInt(h.slice(3,5),16), parseInt(h.slice(5,7),16)];
    return h.match(/\d+/g).map(Number);
  }
  function lerpColor(a, b, t){
    var A = hexRgb(a), B = hexRgb(b);
    return "rgb(" + A.map(function(v, i){ return Math.round(v + (B[i] - v) * t); }).join(",") + ")";
  }
  /* 天空色板：黎明 5:00 → 上午 9:00 → 正午 13:00 → 黄昏 18:00 → 夜 21:00 */
  var SKY_STOPS = [
    {t:300,  c:["#6f5f97","#c97b8e","#ff9e57","#ffc98a"]},
    {t:540,  c:["#8fd0e8","#c4e9f4","#ffe6ba","#ffd9a0"]},
    {t:780,  c:["#6fc3e8","#a9dcf0","#e8f6f4","#ffe6ba"]},
    {t:1080, c:["#7a5f97","#c97b8e","#ff9e57","#ffb03a"]},
    {t:1260, c:["#26335e","#3d4479","#6f5f97","#a34e5f"]}
  ];
  function skyAt(min){
    if (min <= SKY_STOPS[0].t) return SKY_STOPS[0].c;
    for (var i = 1; i < SKY_STOPS.length; i++){
      if (min <= SKY_STOPS[i].t){
        var a = SKY_STOPS[i-1], b = SKY_STOPS[i], t = (min - a.t) / (b.t - a.t);
        return a.c.map(function(c, j){ return lerpColor(c, b.c[j], t); });
      }
    }
    return SKY_STOPS[SKY_STOPS.length - 1].c;
  }
  function updateScene(perDay, total, ot, crossDay){
    if (perDay) lastScene = {perDay:perDay, total:total, ot:ot, crossDay:crossDay};
    if (!lastScene) return;
    perDay = lastScene.perDay; total = lastScene.total; ot = lastScene.ot; crossDay = lastScene.crossDay;
    var focus = (sceneDay >= 0 && perDay[sceneDay] && perDay[sceneDay].paid > 0 && perDay[sceneDay].inn !== null) ? sceneDay : -1;
    var starts = perDay.filter(function(d){ return d.paid > 0 && d.inn !== null; }).map(function(d){ return d.inn; });
    var empty = starts.length === 0;
    var startMin = empty ? 540 : (focus >= 0 ? perDay[focus].inn
      : Math.round(starts.reduce(function(s, v){ return s + v; }, 0) / starts.length));
    var otF = Math.min(1, ot / 240);               /* 4h 加班 = 黄昏拉满 */
    var night = startMin < 300 || startMin >= 1200;
    var t = Math.max(0, Math.min(1, (startMin - 300) / 900));
    var sunX = 84 + 498 * t + otF * 18;
    var sunY = 254 - Math.sin(Math.PI * t) * 158 + otF * 26;
    if (night){ sunX = startMin < 300 ? 110 : 626; sunY = 336; }
    var sun = $("#sceneSun");
    if (sun) sun.setAttribute("transform", "translate(" + sunX.toFixed(0) + "," + sunY.toFixed(0) + ")");
    var sky = skyAt(night ? 1260 : startMin);
    if (!night && otF > 0){ /* 加班把天空往黄昏色板推，文案与画面一致 */
      var duskSky = skyAt(1080);
      sky = sky.map(function(c, i){ return lerpColor(c, duskSky[i], otF * 0.52); });
    }
    ["#skyStop1","#skyStop2","#skyStop3","#skyStop4"].forEach(function(id, i){
      var el = $(id); if (el) el.setAttribute("stop-color", sky[i]);
    });
    var dusk = $("#duskOverlay");
    if (dusk) dusk.setAttribute("opacity", (0.03 + otF * 0.3 + (night ? 0.32 : 0)).toFixed(2));
    var lampOn = Math.max(night ? 1 : 0, 0.22 + otF * 0.78, startMin >= 1020 ? 0.85 : 0);
    $$(".lamp-glow").forEach(function(el){ el.setAttribute("opacity", lampOn.toFixed(2)); });
    $$(".lamp-cone").forEach(function(el){ el.setAttribute("opacity", (lampOn * 0.34).toFixed(2)); });
    var win = $("#townWindows");
    if (win) win.setAttribute("opacity", (0.22 + Math.max(otF, night ? 1 : 0) * 0.78).toFixed(2));
    var stars = $("#sceneStars");
    if (stars) stars.setAttribute("opacity", (night ? 0.95 : otF * 0.35).toFixed(2));
    var moon = $("#sceneMoon");
    if (moon) moon.setAttribute("opacity", night ? 1 : (otF * 0.55).toFixed(2));
    var hourHand = $("#clockHour"), minHand = $("#clockMin");
    if (hourHand) hourHand.setAttribute("transform", "rotate(" + (((startMin / 60) % 12) * 30).toFixed(1) + " 315 222)");
    if (minHand) minHand.setAttribute("transform", "rotate(" + ((startMin % 60) * 6).toFixed(1) + " 315 222)");
    /* 骑车人：0h 在路口，40h 到终点旗，加班再往前探一点 */
    var prog = Math.max(0, Math.min(1.06, total / 2400));
    var pts = [[96,372],[238,350],[372,334],[492,328],[592,310],[634,306]];
    const frame=$('.town-scene').getBoundingClientRect();
    const span=Math.min(720,378*frame.width/Math.max(1,frame.height));
    const edge=(720-span)/2+52;
    const mapX=x=>Math.max(edge,Math.min(720-edge,x));
    if(frame.width){
      const stats=$(".dial-main").getBoundingClientRect();
      const start=stats.top>=frame.bottom-3?96:(720-span)/2+(stats.right-frame.left)*span/frame.width+48;
      const hi=mapX(634),lo=Math.min(hi,mapX(Math.max(96,start)));
      const x=lo+(hi-lo)*Math.min(1,prog);
      prog=(pts.findIndex((pt,i)=>i>0&&pt[0]>=x)-1);
      prog=Math.max(0,Math.min(pts.length-2,prog));
      prog=(prog+(x-pts[prog][0])/(pts[prog+1][0]-pts[prog][0]))/(pts.length-1);
    }
    var seg = Math.min(pts.length - 2, Math.floor(prog * (pts.length - 1)));
    var segT = Math.min(1, prog * (pts.length - 1) - seg);
    var cx = pts[seg][0] + (pts[seg+1][0] - pts[seg][0]) * segT;
    var cy = pts[seg][1] + (pts[seg+1][1] - pts[seg][1]) * segT;
    var cyclist = $("#sceneCyclist");
    if (cyclist) cyclist.setAttribute("transform", "translate(" + cx.toFixed(0) + "," + cy.toFixed(0) + ")");
    var cap = $("#sceneCaption");
    if (cap){
      cap.innerHTML = sceneDay >= 0 && focus < 0 ? "<b>" + DAYS[sceneDay].name + "</b> · " + (errorField?.[0] === sceneDay ? "Check shift" : "Day off") : empty
        ? "A quiet town — <b>add a shift</b>, sun comes up"
        : (focus >= 0
            ? "<b>" + DAYS[focus].name + "</b> starts " + fmtClock(startMin)
            : "Avg start <b>" + fmtClock(startMin) + "</b>")
          + (ot > 0 ? " · <b>" + fmtH(ot) + " overtime</b> → dusk, lamps on" : " · sun follows your punch");
    }
    var card = $("#townCard");
    if (card) card.setAttribute("aria-label", "Week dial summary. " + (cap ? cap.textContent : ""));
  }
 const jump=el=>{
   if(!el)return;
   for(let p=el;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;
   el.scrollIntoView({block:'start'});
 };
 let showingSample=false, pending=null;
 const status=id('save-state');
 const updateStatus=()=>{
   if(showingSample||pending)return;
   const msg=status.textContent;
   $('.status-badge').textContent=/^Saved/.test(msg)?'Saved':/Unsaved|saving/i.test(msg)?'Saving…':/failed|unable|conflict/i.test(msg)?'Check storage':'Draft';
   $('.status-badge').title=msg;
 };
 new MutationObserver(updateStatus).observe(status,{childList:true,subtree:true,characterData:true});
 updateStatus();
 const say=(key,value)=>$(key).textContent=value;
 let draft='',cardId,visible=false;
 function commit(i){
   if(checkDraft(rows[i]))return;
   const row=rows[i],patch={in:$('.in',row).value,out:$('.out',row).value,meal:$('.brk',row).value};
   const card=read(),current=card.rows[i];
   if(!patch.in&&!patch.out&&!Number(patch.meal)){
     patch.rate='';
   }else if(patch.in&&patch.out&&!card.hideRate&&!current.rate&&!(current.in&&current.out)){
     const rates=new Set(card.rows.filter((r,k)=>k!==i&&r.in&&r.out).map(r=>r.rate||''));
     const common=rates.size===1?[...rates][0]:rates.size?'':draft;
     if(common)patch.rate=common;
   }
   if(!edit(i,patch))setMode(true);
 }
 blockEl.addEventListener('input',e=>{
   commit(rows.indexOf(e.target.closest('.day-row')));
 });
 $('#rate').oninput=e=>{
   checkDraft(e.target.parentElement);
   $('#previewWeek').hidden=true;
 };
 $('#rate').onchange=e=>{
   const field=e.target;
   if(!field.checkValidity()){field.reportValidity();return;}
   if(field.placeholder==='Mixed'&&!confirm('Replace all shift rates?')){field.value='';return;}
   draft=field.value;
   if(read().rows.some(r=>r.in&&r.out))edit('rate',draft);
 };
 $('#startBlank').onclick=()=>edit('blank');
 $('#useShifts').onclick=()=>edit('use');
 function acceptSample(){
   return !showingSample||(confirm('Use these example shifts as a new time card and save them in this browser?')&&edit('use'));
 }
 $('#roundPreview').onchange=e=>{
   if(showingSample)return edit('interval',Number(e.target.value));
   const control=id('rounding');control.value=e.target.value;
   control.dispatchEvent(new Event('change',{bubbles:true}));
 };
 for(const [key,target] of Object.entries({hidePay:'hide-rate',otChoice:'federal',applyMonday:'apply-monday',copyLast:'copy-prior',copySummary:'copy-summary'})){
   $('#'+key).onclick=e=>{
     if(showingSample){
       if(key==='hidePay')return edit('hideRate',e.target.checked);
       if(key==='otChoice')return edit('federalOvertime',e.target.checked);
       if(key==='applyMonday')return edit(key);
       if(key==='copyLast')edit('blank');
       if(key==='copySummary'&&!acceptSample())return;
     }
     id(target).click();
   };
 }

 $('#heroClockOut').onclick=$('#clockOutToggle').onclick=()=>jump(id('clock-out'));
 for(const btn of $$('[data-sample]'))btn.onclick=()=>{
   if(btn.dataset.sample==='retail'){location.href='/biweekly-time-card-calculator/';return;}
   id('example-'+btn.dataset.sample).click();
 };
 for(const btn of $$('[data-export]'))btn.onclick=()=>{
   const invalid=visible&&$$('input').find(el=>!el.checkValidity());
   if(invalid){invalid.reportValidity();return;}
   if(!acceptSample())return;
   const target=id(btn.dataset.export==='pdf'?'print':btn.dataset.export);
   if(!target||target.disabled||!read().rows.some(r=>r.in&&r.out)){
     jump(visible?rowsEl:id('main'));if(visible)($('.error input')||$('.in')).focus({preventScroll:true});return;
   }
   target.click();
 };
 new MutationObserver(()=>say('#exportNote',id('export-msg').textContent)).observe(id('export-msg'),{childList:true,subtree:true,characterData:true});
 const main=id('main'),editor=main.querySelector('.workbench'),host=root.host;
 const switcher=document.createElement('button');
 switcher.id='editor-switch';switcher.type='button';switcher.className='secondary';
 main.prepend(switcher);
 const resume=editor.querySelector('.resume-card');
 if(resume)switcher.after(resume);
 const params=new URLSearchParams(location.search);
 let advanced=params.has('id')||params.has('template')||editor.contains(id(location.hash.slice(1))), chosen=-1;
 function mode(){
   const detailed=advanced||!visible;
   editor.hidden=!detailed;
   host.toggleAttribute('data-detail',detailed);
   document.body.classList.toggle('simple-week',!detailed);
   switcher.hidden=!visible;
   switcher.textContent=detailed?'← Back to week at a glance':showingSample?'Start blank in detailed editor':'Open detailed editor';
   switcher.setAttribute('aria-expanded',String(detailed));
   $('#detailsLink').textContent=showingSample?'Use example in detailed editor':'Dates & advanced settings';
 }
 function setMode(next){
   if(!next){
     const incomplete=editor.querySelector('input[data-row]:invalid');
     if(incomplete){jump(incomplete);incomplete.focus();incomplete.reportValidity();return;}
   }
   if(next&&pending){focusDraft();return;}
   if(next&&showingSample)edit('blank');
   advanced=next;mode();
   const target=next?main:$('#bench');
   jump(target);
 }
 switcher.onclick=()=>setMode(!advanced);
 $('#previewWeek').onclick=()=>edit('preview');
 $('#detailsLink').onclick=()=>{if(acceptSample())setMode(true);};
 function revealHash(){
   const target=id(location.hash.slice(1));
   if(target&&editor.contains(target)){setMode(true);if(!pending)jump(target);}
 }
 window.addEventListener('hashchange',revealHash);
 const notice=document.createElement('div');
 notice.className='entry-notice';notice.setAttribute('role','status');
 $('.summary').before(notice);
 const focusIssue=document.createElement('button');
 focusIssue.type='button';focusIssue.className='chip';
 notice.after(focusIssue);
 let errorField=null;
 // Native badInput can have an empty .value. Keep the entire row in the
 // DOM until it can be committed together, including edits to sibling fields.
 let restoreDraftUI=null;
 function checkDraft(container){
   const invalid=$$('input',container).find(el=>!el.validity.valid);
   if(!invalid&&!pending)return false;
   if(!pending){
     const labels=$$('.sum-label,.dial-center-sub').map(el=>[el,el.textContent]);
     for(const [el] of labels)el.textContent='Last calculated';
     const previous=[notice.textContent,notice.hidden,focusIssue.textContent,focusIssue.hidden];
     const locked=$$('#panel-timecard input:not(:disabled),#roundPreview:not(:disabled)').filter(el=>!container.contains(el));
     locked.forEach(el=>el.disabled=true);
     restoreDraftUI=()=>{
       for(const [el,text] of labels)el.textContent=text;
       locked.forEach(el=>el.disabled=false);
       [notice.textContent,notice.hidden,focusIssue.textContent,focusIssue.hidden]=previous;
       reports.forEach(button=>button.setAttribute('aria-disabled',String(!!errorField)));
     };
   }
   if(pending)pending.removeAttribute('aria-invalid');
   pending=invalid||null;
   edit('draft',pending);
   const badge=$('.status-badge');
   badge.toggleAttribute('data-pending',!!pending);
   if(!pending){
     restoreDraftUI();restoreDraftUI=null;
     updateStatus();
     return false;
   }
   pending.setAttribute('aria-invalid','true');
   badge.textContent='Not saved';
   badge.title=notice.textContent='Check '+(pending.id==='rate'?'hourly rate':pending.getAttribute('aria-label'))+'. '+pending.validationMessage;
   notice.hidden=false;
   focusIssue.hidden=false;focusIssue.textContent='Fix entry';
   reports.forEach(button=>button.setAttribute('aria-disabled','true'));
   const row=pending.closest('.day-row');
   if(row){
     row.classList.add('error');
     $('.row-warn',row).textContent=pending.validationMessage;
   }
   return true;
 }
 function focusDraft(){
   pending.scrollIntoView({block:'center'});
   pending.focus({preventScroll:true});
   pending.reportValidity();
 }
 function guardDraft(e){
   if(!pending||!e.target.closest('#panel-timecard'))return;
   if(e.target.closest('.day-row,.input-wrap')===pending.closest('.day-row,.input-wrap')&&e.target.matches('input'))return;
   if(e.target.closest('button,select,input,.time-block,.block-track,.switch')){
     e.preventDefault();e.stopImmediatePropagation();focusDraft();
   }
 }
 root.addEventListener('click',guardDraft,true);
 root.addEventListener('pointerdown',e=>{if(e.target.closest('.time-block'))guardDraft(e);},true);
 root.addEventListener('keydown',e=>{if(e.target.closest('.time-block'))guardDraft(e);},true);
 function selectDay(i,focus=false){
   if(pending){focusDraft();return;}
   chosen=i;sceneDay=i;
   rows.forEach((row,j)=>{
     row.hidden=j!==i;
     const parent=blockTracks[j].parentElement;
     parent.classList.toggle('picked',j===i);
     $('.block-day',parent).setAttribute('aria-expanded',String(j===i));
   });
   updateScene();
   if(i<0)return;
   if(focus)$(focus===true?'.in':focus,rows[i]).focus({preventScroll:true});
   const rect=rows[i].getBoundingClientRect();
   if(rect.bottom>innerHeight||rect.top<0)rows[i].scrollIntoView({block:'nearest'});
 }
 focusIssue.onclick=()=>{if(pending)return focusDraft();if(errorField)selectDay(...errorField);};
 blockTracks.forEach((track,i)=>{
   const parent=track.parentElement,btn=$('.block-day',parent);
   rows[i].id='entry-'+i;rows[i].hidden=true;
   parent.append(rows[i]);
   btn.setAttribute('aria-controls',rows[i].id);
   btn.setAttribute('aria-expanded','false');
   btn.onclick=()=>selectDay(chosen===i?-1:i);
   track.onclick=e=>{if(!e.target.closest('.time-block'))selectDay(i);};
   const info=document.createElement('span');info.className='track-info';parent.append(info);
 });
 const now=$('#rulerScale').appendChild(document.createElement('b'));
 now.className='now-marker';now.textContent='NOW';
 function tick(){
   const date=new Date(),x=pct(date.getHours()*60+date.getMinutes())+'%';
   blockEl.style.setProperty('--now',x);
   now.style.left='clamp(17px,'+x+',calc(100% - 17px))';
 }
 tick();setInterval(tick,15000);
 document.addEventListener('visibilitychange',tick);
 const townFrame=$('#townCard');
 townFrame.toggleAttribute('data-compact',townFrame.clientWidth<540);
 // Defer changes to card height until after resize notifications are delivered.
 let resizeFrame=0;
 new ResizeObserver(()=>{
   if(resizeFrame)return;
   resizeFrame=requestAnimationFrame(()=>{
     resizeFrame=0;
     townFrame.toggleAttribute('data-compact',townFrame.clientWidth<540);
     updateScene();
   });
 }).observe(townFrame);
 const reports=$$('[data-export],#copySummary');
 root.addEventListener('click',e=>{
   if(!visible||!e.target.closest('[data-export],#copySummary'))return;
   if(errorField){
     e.stopImmediatePropagation();selectDay(...errorField);
   }
 },true);
 function render(card,result,sample,demo=false){
   if(pending)return;
   showingSample=demo;
   $('#previewWeek').hidden=demo||!!card.rev||card.rows.some(r=>r.in||r.out||r.meal||r.rate)||!!draft;
   $('#demoActions').hidden=!demo;
   $('.status-badge').hidden=demo;
   $('.dial-label').textContent=demo?'Sample week · on the dial':'This week · on the dial';
   if(!demo)updateStatus();
   $('.sample-badge').hidden=!sample;
   visible=card.mode==='weekly'&&card.rows.length===7&&card.rows.every((r,i)=>r.kind==='work'&&!r.breakRanges&&!r.overnight&&Date.parse(r.date)===Date.parse(card.start)+86400000*i);
   $('#panel-timecard').hidden=!visible;
   mode();
   if(cardId!==card.id&&chosen!==-1)selectDay(-1);
   if(cardId!==card.id)draft='';
   $('.status-badge').setAttribute('aria-live','polite');
   if(cardId!==card.id||card.hideRate||!visible){draft='';$('#rate').value='';sceneDay=-1;}
   cardId=card.id;
   if(!visible){
     say('#dialGross','—');say('#sumGross','—');say('#exportNote','');
     return;
   }
   const rates=new Set(card.rows.filter(r=>r.in&&r.out).map(r=>r.rate||''));
   const rate=$('#rate');
   rate.disabled=card.hideRate;
   rate.placeholder=card.hideRate?'Hidden':rates.size>1?'Mixed':'Optional';
   if(root.activeElement!==rate)rate.value=card.hideRate||rates.size>1?'':rates.size?[...rates][0]:draft;
   $('#hidePay').checked=card.hideRate;
   $('#otChoice').checked=card.federalOvertime;
   $('#roundPreview').value=card.interval;
   const total=result.totalMinutes||0, ot=result.valid&&card.federalOvertime?result.weeks.reduce((sum,w)=>sum+w.overtime,0):0,reg=total-ot;
   const gross=card.hideRate?'Hidden':!total||result.grossCents==null?'—':fmtMoney(result.grossCents/100);
   let running=0;
   errorField=null;
   const firstIssue=result.errors?.[0];
   const parts=timelineParts(result);
   const perDay=card.rows.map((r,i)=>{
     const line=result.lines.find(l=>l.index===i),paid=line?.worked||0;
     const date=new Date(r.date+'T12:00Z'),name=date.toLocaleDateString('en-US',{weekday:'long',timeZone:'UTC'}),short=name.slice(0,3);
     DAYS[i]={name,short};
     const row=rows[i];
     $('.day-name',row).textContent=name;
     $('.day-date',row).textContent=date.toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
     $('.block-day',blockTracks[i].parentElement).textContent=short;
     $('i',rulerDays[i]).textContent=name[0];$('span',rulerDays[i]).textContent=short.toUpperCase();
     for(const [key,v,label] of [['in',r.in,'clock in'],['out',r.out,'clock out'],['brk',r.meal,'unpaid break minutes']]){
       const el=$('.'+key,row);el.setAttribute('aria-label',name+' '+label);
       if(root.activeElement!==el)el.value=v||'';
     }
     const issue=result.errors?.find(x=>x.index===i);
     const target=!r.in?'.in':!r.out?'.out':issue?.focusKey==='meal'?'.brk':'.in';
     if( issue&&!errorField)errorField=[i,target];
     const parent=blockTracks[i].parentElement;
     $('.block-day',parent).setAttribute('aria-label',name+' · '+(issue?'Check shift':paid?fmtH(paid):'Add shift'));
     parent.classList.toggle('needs-check',!!issue);
     $('.track-info',parent).textContent=issue?'Check shift':paid?r.in+' – '+r.out+(line.isOvernight?' +1d':'')+'  ·  '+fmtH(paid):'';
     row.classList.toggle('error',!!issue);
     $$('input',row).forEach(el=>{
       el.setAttribute('aria-invalid',String(!!issue&&el.matches(target)));
       el.setAttribute('aria-describedby','warning-'+i);
     });
     $('.row-warn',row).id='warning-'+i;
     $('.row-warn',row).textContent=issue?.message||'';
     $('.t-hm',row).textContent=fmtHM(paid);$('.t-dec',row).textContent=fmtH(paid);
     running+=paid;
     return {inn:parseTime(r.in),out:parseTime(r.out),brk:Number(r.meal)||0,paid,overnight:line?.isOvernight,otPart:0,...parts.get(i)};
   });
   const crossDay=perDay.some(d=>d.overnight);
   if(!total&&result.valid)errorField=[0,'.in'];
   if(!result.valid&&!errorField)errorField=[0,'.in'];
   notice.hidden=result.valid;
   notice.textContent=result.valid?'':DAYS[errorField[0]].name+' · '+(firstIssue?.message||result.message||'Review time entries')+(running?' · Completed shifts: '+fmtH(running):'');
   focusIssue.hidden=!errorField;
   focusIssue.textContent=!result.valid?'Fix '+DAYS[errorField[0]].short+' entry':'Add a shift';
   reports.forEach(button=>button.setAttribute('aria-disabled',String(!!errorField)));
   $('.ot-track').hidden=!result.valid||!card.federalOvertime;
   $('#odometer').hidden=!result.valid;
   $('.sum-rows').hidden=!result.valid;
   updateOdometer(total);
   say('#srTotal',result.valid?fmtH(total)+' worked':'Check entries');
   say('#sumTotal',fmtH(total));say('#sumTotalHM',result.valid?fmtHM(total):'Pending');
   say('#sumReg',fmtH(reg));say('#sumOt',card.federalOvertime?fmtH(ot):'Off');
   say('#sumGross',gross);say('#dialGross',gross);
   say('#formula',!result.valid?'Complete the highlighted shift before exporting.':card.interval!==1?'Totals use exact punches. See rounding preview in detailed settings.':!card.federalOvertime?'Straight time only. Enable overtime to estimate the weekly premium.':'Weekly overtime estimate based on entered shifts.');
   say('#otLabelLeft',fmtH(reg));say('#otLabelRight',fmtH(ot)+' OT');
   $('#barReg').style.width=Math.min(reg/2880*100,100)+'%';
   $('#barOt').style.width=Math.min(ot/2880*100,100-reg/2880*100)+'%';
    /* 表盘:270° = 48h,弧长 377 */
    var ARC = 377, MAXMIN = 2880;
    var regLen = Math.min(reg, MAXMIN) / MAXMIN * ARC;
    var otLen = Math.min(ot, Math.max(0, MAXMIN - reg)) / MAXMIN * ARC;
    $("#dialReg").setAttribute("stroke-dasharray", regLen.toFixed(1) + " 503");
    var dialOt = $("#dialOt");
    dialOt.setAttribute("stroke-dasharray", otLen.toFixed(1) + " 503");
    dialOt.setAttribute("stroke-dashoffset", (-regLen).toFixed(1));
    $("#dialNum").textContent = fmtH(total);
    $("#dialRegVal").textContent = fmtH(reg);
    $("#dialOtVal").textContent = card.federalOvertime?fmtH(ot):"Off";
    if(!result.valid){
      $('#dialNum').textContent='Check';
      $('#dialRegVal').textContent=$('#dialOtVal').textContent='—';
    }
    var badge = $("#otBadge");
    var hadOt = badge.classList.contains("show");
    badge.classList.toggle("show", ot > 0);
    if (ot > 0 && !hadOt){ badge.classList.remove("pop"); void badge.offsetWidth; badge.classList.add("pop"); }
    badge.textContent = "⚠ " + fmtH(ot) + " overtime · 1.5×";
    /* 周刻度尺 + 天空时间块 */
    perDay.forEach(function(d, i){
      rulerDays[i].classList.toggle("filled", d.paid > 0 && d.otPart === 0);
      rulerDays[i].classList.toggle("ot", d.otPart > 0);

      var track = blockTracks[i];
      track.innerHTML = "";
      if (d.inn === null || d.out === null || d.paid === 0){
        track.innerHTML = '<span class="block-empty"><span class="empty-art" aria-hidden="true">' +
          '<svg width="34" height="22" viewBox="0 0 34 22"><circle cx="25" cy="7" r="5" fill="#ffd166"/>' +
          '<path d="M0 22Q9 12 18 17T34 15V22Z" fill="#2c7045"/><path d="M6 17l5-6 5 6z" fill="#c65d21"/>' +
          '<rect x="8" y="16" width="6" height="5" fill="#fffaf0"/></svg></span>' +
          (d.inn === null && d.out === null ? "Day off" : "Incomplete") + "</span>";
      } else {
        var segs = [];
        if (d.overnight){
          segs.push([d.inn, SCALE_END]);
          if (d.out > SCALE_START) segs.push([SCALE_START, d.out]);
        } else {
          segs.push([d.inn, d.out]);
        }
        segs.forEach(function(seg, si){
          var left = pct(seg[0]), width = Math.max(1.5, pct(seg[1]) - left);
          var block = document.createElement("div");
          block.className = "time-block";
          block.style.left = left + "%";
          block.style.width = width + "%";
          block.style.background = DAY_COLORS[i];
          var label = si === 0 ? fmtHM(d.inn % 720 === 0 ? 720 : d.inn % 720) + "–" + fmtHM(d.out % 720 === 0 ? 720 : d.out % 720) + (d.overnight ? " +1d" : "") + " · " + (Number((d.paid / 60).toFixed(2))) + "h" : "";
          var spanMin = (d.overnight ? d.out + 1440 : d.out) - d.inn;
          block.setAttribute("data-day", i);
          block.setAttribute("tabindex", "0");
          block.setAttribute("role", "button");
          var tipText = DAYS[i].name + " · " + fmtClock(d.inn) + " – " + fmtClock(d.out) + (d.overnight ? " (+1 day)" : "") +
            " · " + fmtH(d.paid) + " paid" + (d.brk ? " · " + d.brk + "m unpaid break" : "") +
            (d.otPart ? " · " + fmtH(d.otPart) + " at 1.5×" : "");
          block.setAttribute("aria-label", tipText + ". Drag to move, drag ends to resize, arrow keys nudge 15 minutes, Enter edits below.");
          var inSun = d.inn >= 360 && d.inn < 1080, outSun = d.out >= 360 && d.out < 1080;
          var epStart = si === 0 ? '<i class="endpoint start ' + (inSun ? "sun" : "moon") + '" aria-hidden="true">' + (inSun ? "☀" : "☾") + "</i>" : "";
          var epEnd = si === segs.length - 1 ? '<i class="endpoint end ' + (outSun ? "sun" : "moon") + '" aria-hidden="true">' + (outSun ? "☀" : "☾") + "</i>" : "";
          block.innerHTML =
            epStart + "<span>" + label.replace(/ (· [^ ]+h)$/, ' <span class="blk-h">$1</span>') + "</span>" + epEnd +
            '<span class="block-tip" aria-hidden="true">' + tipText + "</span>";
          const offset=seg[0]+si*1440-d.inn,length=seg[1]-seg[0];
          // Elapsed-mode DST days can have more/fewer real minutes than the dial.
          for(const span of d.spans||[]){
            const a=Math.max(0,span.a*spanMin/d.duration-offset);
            const b=Math.min(length,span.b*spanMin/d.duration-offset);
            if(b<=a)continue;
            const mark=document.createElement('div');
            mark.className=span.kind;
            mark.style.left=a/length*100+'%';
            mark.style.width=(b-a)/length*100+'%';
            if(span.kind==='break-gap')mark.title='Unpaid break '+d.brk+'m'+(span.estimated?' (illustrative position)':'');
            block.prepend(mark);
          }
          block.classList.toggle('brief',width<24);
          track.appendChild(block);
        });
      }

      
      var nowLine = document.createElement("div");
      nowLine.className = "now-line";

      track.appendChild(nowLine);
    });

    updateScene(perDay, total, ot, crossDay);
  }
  /* 选中某天（编辑行 / 轨道块）→ 小镇太阳切到那天的上班时间 */
  rows.forEach(function(row, i){
    row.addEventListener("focusin", function(){ sceneDay = i; updateScene(); });
    row.addEventListener("pointerdown", function(){ sceneDay = i; updateScene(); });
  });
  blockEl.addEventListener("focusin", function(e){
    var block = e.target.closest ? e.target.closest(".time-block") : null;
    if (block){ sceneDay = +block.getAttribute("data-day"); updateScene(); }
  });
  /* 拖时间块编辑起止(块身移动 / 两端缩放,15 分钟吸附);单击跳行 */
  function minToTime(m){ m = ((Math.round(m) % 1440) + 1440) % 1440;
    return (m / 60 < 10 ? "0" : "") + Math.floor(m / 60) + ":" + (m % 60 < 10 ? "0" : "") + (m % 60); }
  function resizeAllowed(i,minutes){
    if(minutes>0&&minutes<1440)return true;
    selectDay(i);
    rows[i].classList.add('error');
    $('.row-warn',rows[i]).textContent='Shift unchanged. Use the detailed editor for 24 hours or split a longer shift.';
    return false;
  }
  blockEl.addEventListener("pointerdown", function(e){
    var block = e.target.closest ? e.target.closest(".time-block") : null;
    if (!block) return;
    var i = +block.getAttribute("data-day");
    var track = blockTracks[i], rect = track.getBoundingClientRect();
    var inn0 = parseTime($(".in", rows[i]).value), out0 = parseTime($(".out", rows[i]).value);
    if (inn0 === null || out0 === null) return;
    var dur = out0 - inn0; if (dur < 0) dur += 1440;
    sceneDay=i;updateScene();
    var x0 = e.clientX, moved = false, lastDm = null;
    var dragTip = $("#dragTip");
    block.classList.add("dragging");
    var br = block.getBoundingClientRect();
    var mode = e.clientX-br.left<14&&block.querySelector('.endpoint.start')?'in':
      br.right-e.clientX<14&&block.querySelector('.endpoint.end')?'out':'move';
    function onMove(ev){
      var dm = Math.round(((ev.clientX - x0) / rect.width * 1440) / 15) * 15;
      if (dm===lastDm||(!moved&&dm===0))return;
      moved=true;
      if (dm !== lastDm){
        lastDm = dm;
        track.classList.add("snap");
        setTimeout(function(){ track.classList.remove("snap"); }, 160);
      }
      if(mode!=='move'&&!resizeAllowed(i,dur+(mode==='in'?-dm:dm)))return;
      if (mode === "move"){
        $(".in", rows[i]).value = minToTime(inn0 + dm);
        $(".out", rows[i]).value = minToTime(inn0 + dm + dur);
      } else if (mode === "in"){
        $(".in", rows[i]).value = minToTime(inn0 + dm);
      } else {
        $(".out", rows[i]).value = minToTime(inn0 + dur + dm);
      }
      commit(i);
      var nb = track.querySelector(".time-block");
      if (nb) nb.classList.add("dragging");
      if (dragTip){
        dragTip.textContent = DAYS[i].short + " " + fmtClock(parseTime($(".in", rows[i]).value) || 0) +
          " – " + fmtClock(parseTime($(".out", rows[i]).value) || 0) + " · snaps to 15 min";
        dragTip.style.left = ev.clientX + "px";
        dragTip.style.top = ev.clientY + "px";
        dragTip.classList.add("show");
      }
    }
    function onUp(){
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
      track.classList.remove("snap");
      if (dragTip) dragTip.classList.remove("show");
      var nb2 = track.querySelector(".time-block");
      if (nb2) nb2.classList.remove("dragging");
      selectDay(i);
    }
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
    e.preventDefault();
  });
  /* 轨道块键盘编辑:Enter 跳行,←/→ 移动 15 分钟,Shift+←/→ 改下班 */
  blockEl.addEventListener("keydown", function(e){
    var block = e.target.closest ? e.target.closest(".time-block") : null;
    if (!block) return;
    var i = +block.getAttribute("data-day");
    var inn0 = parseTime($(".in", rows[i]).value), out0 = parseTime($(".out", rows[i]).value);
    if (inn0 === null || out0 === null) return;
    var dur = out0 - inn0; if (dur < 0) dur += 1440;
    if (e.key === "Enter" || e.key === " "){
      e.preventDefault();
      selectDay(i,true);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight"){
      e.preventDefault();
      var dm = (e.key === "ArrowRight" ? 15 : -15);
      if(e.shiftKey&&!resizeAllowed(i,dur+dm))return;
      if (e.shiftKey){ $(".out", rows[i]).value = minToTime(inn0 + dur + dm); }
      else { $(".in", rows[i]).value = minToTime(inn0 + dm); $(".out", rows[i]).value = minToTime(inn0 + dm + dur); }
      commit(i);
      var nb = blockTracks[i].querySelector(".time-block");
      if (nb) nb.focus({preventScroll:true});
    }
  });
 return render;
}
