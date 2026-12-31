(() => {
  'use strict';
  let world = document.querySelector('canvas.field');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  // Read the preference on change. Polling .matches in the animation
  // callback can stop a frame before Chromium delivers its reset event.
  let reduced=reduce.matches;
  const brushConfig = {
    radius: .11, minRadius: 56, maxRadius: 145,
    frequency: 1.75, damping: .40, spread: 1.48, tipDelay: .05,
    part: .27
  };

  let landscape, brush, area, pointer=null, contact=null;
  let gust=null;
  let visible=false, time=0, previous=0, due=0, raf=0, pixelRatio=0;
  const strokes=[];

  // A software GL implementation can claim acceleration even when the
  // performance-caveat flag is set. Use the same canvas fallback in that case.
  let field=MeadowField(world);
  if (!field) {
    const next=world.cloneNode(false);
    world.replaceWith(next);
    world=next;
    field=canvasField(world);
  }
  const assets=MeadowLand.load(field.gpu);
  // Preserve the full scene's automatic quality recovery. Slow displays
  // should still see a detailed hill, even if they run at a lower cadence.
  const LEVELS=[
    [1,2900000,1,1,0],[.7,2000000,1,.85,1000/60],
    [.36,1700000,.85,.85,1000/60],[.25,1400000,.75,.8,1000/30]
  ];
  let level=field.modest ? 2 : 0;
  let interval=1000/30;
  function apply() {
    const [blades,grass,least,size,pause]=LEVELS[level];
    field.setQuality(blades,grass,least,size);
    interval=pause;
  }
  apply();
  function change(next) {
    level=next;
    apply();
    last=0;
  }
  // Step down only when frames arrive late for several seconds. Once the
  // meadow has run smoothly for a while, try the better level again.
  const best=level, worst=LEVELS.length-1;
  let last=0, watched=0, late=0, span=0, settled=0, stirred=0;
  let pace=1000/60, bad=0, good=0, wait=16, trial=0, before=0, origin=level;
  function watch(now) {
    const gap=now-last;
    last=now;
    // Ignore pauses and the busy first moments after loading.
    if (gap>250 || now<settled) { watched=late=span=0; return; }
    watched++;
    if (gap>1.32*pace) late++;
    span+=gap;
    if (span<1200) return;
    const mean=span/watched, slow=late>watched*.25 || mean>1.14*pace;
    watched=late=span=0;
    if (mean<.9*pace) pace=Math.max(1000/60,mean);
    if (!slow) {
      bad=before=0;
      if (trial) trial--;
      if (++good>=wait && level>best && now-stirred>2000) {
        good=0;
        trial=8;
        change(level-1);
      }
      return;
    }
    good=0;
    if (++bad<(trial || mean>45 ? 2 : 3)) return;
    bad=0;
    if (trial) {
      // The better level is too much. Wait much longer before the next try.
      trial=0;
      wait*=4;
      change(level+1);
    } else if (level<worst) {
      if (!before) { before=mean; origin=level; }
      change(level+1);
    } else if (mean<36 && !(mean<.9*before)) {
      // Lighter grass did not help, so something else sets the pace, such as
      // a battery saver or a slow display. Accept it and keep the detail.
      pace=mean;
      if (before) change(origin);
      before=0;
    }
  }

  // The canvas displays just the bottom 42% of the original meadow.
  // Keep the virtual height so the physics, hill and blades agree.
  function size() {
    const rect=world.getBoundingClientRect();
    const w=Math.round(rect.width), h=Math.round(rect.height/.42);
    if (!w || !h) return;
    if (landscape && landscape.w===w && landscape.h===h && pixelRatio===devicePixelRatio) return;
    pixelRatio=devicePixelRatio;
    brush=new GrassBrush(w,h,brushConfig);
    strokes.length=0;
    pointer=contact=gust=null;
    landscape=MeadowLand.create(w,h);
    field.setScene(landscape,brush);
    field.draw(time);
  }
  // Sweep a single gust across the grass as day changes to night.
  function blow(now) {
    const k=Math.min(1,(now-gust.start)/460), {w,h}=landscape;
    const x=(gust.reverse ? 1.1-1.2*k : 1.2*k-.1)*w, dx=x-gust.x;
    if (dx) for (const y of [.80,.93]) {
      strokes.push({x:gust.x,y:y*h,dx,dy:0,power:.72,dt:.016});
      field.shed?.(x,y*h,dx,0,.95);
    }
    gust=k<1 ? {...gust,x} : null;
  }

  new MutationObserver(()=>{
    if (!landscape || reduced || !visible || document.hidden) return;
    const reverse=document.documentElement.dataset.theme==='dark';
    gust={start:performance.now(),reverse,x:(reverse ? 1.1 : -.1)*landscape.w};
  }).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});

  function frame(now) {
    raf=0;
    if (reduced || document.hidden || !visible) return;
    watch(now);
    const ambient=now+3>=due;
    if (gust) blow(now);
    if (ambient || brush.active || strokes.length) {
      const dt=Math.min(.083,Math.max(0,(now-previous)/1000));
      previous=now;
      time+=dt;
      brush.advance(dt,strokes);
      if (ambient) {
        due+=interval;
        if (due<=now) due=now+interval;
      }
      field.draw(time);
    }
    raf=requestAnimationFrame(frame);
  }

  function playback() {
    cancelAnimationFrame(raf);
    pointer=contact=gust=null;
    strokes.length=0;
    if (!landscape) return;
    if (brush.active) brush.reset();
    if (document.hidden || !visible) return;
    if (reduced) {
      field.draw(time);
      return;
    }
    previous=performance.now();
    settled=previous+1500;
    due=previous+interval;
    raf=requestAnimationFrame(frame);
  }

  // How hard the pointer is really moving, from 0 to 1. Single events are
  // noisy: one pixel can arrive within a millisecond. Low-passed speed
  // ignores such twitches, and acceleration gives a sudden flick its punch.
  const motion={speed:0,push:0};
  function effort(distance,seconds) {
    const before=motion.speed;
    motion.speed+=(distance/seconds-before)*-Math.expm1(-seconds/.03);
    const gain=Math.max(0,motion.speed-before)/seconds;
    motion.push+=(gain-motion.push)*-Math.expm1(-seconds/.03);
    return -Math.expm1(-((motion.speed/900)**1.45+motion.push/26000*Math.min(1,motion.speed/300)));
  }
  function sample(event) {
    const x=(event.clientX-area.left)*landscape.w/area.width;
    const y=(.58+.42*(event.clientY-area.top)/area.height)*landscape.h;
    const t=event.timeStamp;
    const from=pointer?.id===event.pointerId ? pointer : null;
    const elapsed=from ? t-from.t : 0;
    if (!from) motion.speed=motion.push=0;
    const power=from ? effort(Math.hypot(x-from.x,y-from.y),Math.max(.001,elapsed*.001)) : 0;
    if (from) {
      const dx=x-from.x, dy=y-from.y;
      if (dx*dx+dy*dy>.001 && (elapsed<160 || Math.hypot(dx,dy)<brush.radius)) {
        strokes.push({x:from.x,y:from.y,dx,dy,power,dt:Math.min(.055,Math.max(.001,elapsed*.001))});
        if (power>.5) field.shed?.(x,y,dx,dy,power);
      }
    }
    pointer={x,y,t,id:event.pointerId};
  }

  function stroke(event) {
    if (!landscape || reduced || !visible || !event.isPrimary) return;
    if (contact!==null ? contact!==event.pointerId : event.pointerType==='touch') return;
    stirred=performance.now();
    // The footer is in document flow. Its screen offset can change with
    // scrolling or with any change to the profile above it.
    area=world.getBoundingClientRect();
    if (!area.width || !area.height) return;
    const samples=event.getCoalescedEvents?.();
    if (samples?.length) for (const point of samples) sample(point);
    else sample(event);
  }

  // Passive events preserve native page scrolling and pinch zoom.
  world.addEventListener('pointermove',stroke,{passive:true});
  world.addEventListener('pointerdown',event=>{
    if (!landscape || reduced || !event.isPrimary || contact!==null) return;
    pointer=null;
    contact=event.pointerId;
    world.setPointerCapture(contact);
    stroke(event);
  },{passive:true});
  world.addEventListener('pointerleave',()=>{
    if (contact===null) pointer=null;
  });
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    world.addEventListener(type,event=>{
      if (event.pointerId===contact) pointer=contact=null;
    });
  }
  reduce.addEventListener('change',event=>{
    reduced=event.matches;
    playback();
  });
  document.addEventListener('visibilitychange',playback);
  assets.then(()=>{
    size();
    new ResizeObserver(()=>{
      const previousScene=landscape;
      size();
      if (!previousScene && landscape) playback();
    }).observe(world);
    window.addEventListener('resize',size);
    new IntersectionObserver(entries=>{
      visible=entries[entries.length-1].isIntersecting;
      playback();
    }).observe(world);
  });
})();
