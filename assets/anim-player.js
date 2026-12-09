/* anim-player.js — 段階（クリック）ごとに進む・戻るアニメーションの再生部品
   パワーポイントのアニメーションを再現したもの（pptx-animation.md）で使う。

   使い方：
     AnimPlayer(document.getElementById("箱のid"), {
       draw: t => { ... },          // 時刻 t（ms）の状態を描く（状態を持たない関数）
       dur: 14000,                  // 全体の長さ（ms）
       steps: [{start, end}, ...],  // クリック1回ぶんの開始・終了時刻（ms）
       speaker: svgのimage要素,      // （任意）スライドの中を動くキャラクター。PC では吹き出しをそのそばに浮かべる
       speakDelays: [ms, ...],      // （任意）クリックごとに，吹き出しを出すまでの時間（キャラクターが歩く時間。動かない段階は 0）
       autoplay: true,              // （任意）見えたときに自動再生する。既定は false（先生の指示：すべて手動で始める）。false のときは最初の状態（0 / N）から始まる
     });
   箱の中に置くもの：
     .anim-panel（図）／ボタン data-act="reset|prev|play|next"／.anim-count（「3 / 12」）／.mo-steps li[data-at]
     ／キャラクターの解説 .anim-narr（img.g-chara と [data-step][data-pose] のセリフ。クリックに合わせて切りかわる）
   操作：
     進む … 「›」ボタン，→キー（プレゼン用リモコンの PageDown も），PC のマウスクリック（図の上），スマホは左へスワイプ
     戻る … 「‹」ボタン，←キー（PageUp も），スマホは右へスワイプ
     ▶／❚❚ … 自動で最後まで再生（くり返す）／一時停止，⏮ … 最初の状態へ
   キー操作は，いちばん画面に大きく見えている（または最後にさわった）アニメーションに効く。 */
(() => {
  const players = [];
  let active = null;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  window.AnimPlayer = (box, { draw, dur, steps, hold = 3000, speaker = null, speakDelay = 600, speakDelays = null, autoplay = false }) => {
    const N = steps.length;
    const btn = box.querySelector('[data-act="play"]');
    const cnt = box.querySelector(".anim-count");
    const lis = [...box.querySelectorAll(".mo-steps li")];
    const panel = box.querySelector(".anim-panel");
    // キャラクターの解説（.anim-narr）：data-step="k" のセリフを，k 回目のクリックのあとに出す（0 は最初）。ポーズは data-pose
    const says = [...box.querySelectorAll(".anim-narr [data-step]")];
    const chara = box.querySelector(".anim-narr .g-chara");
    const row = box.querySelector(".anim-narr");
    const bubble = row && row.querySelector(".narr-bubble");
    let shownSay = -1, closed = false;
    // 吹き出しの × ：閉じても，次の段階になったらまた出る
    if (bubble) {
      const x = document.createElement("button");
      x.type = "button"; x.className = "narr-close"; x.setAttribute("aria-label", "吹き出しを閉じる"); x.title = "吹き出しを閉じる"; x.textContent = "×";
      x.addEventListener("click", e => { e.stopPropagation(); closed = true; row.classList.add("closed"); });
      bubble.prepend(x);
    }
    // ---- PC：吹き出しをスライドの中のキャラクター（speaker）のそばに浮かべる。スマホ：スライドの下 ----
    const wide = matchMedia("(min-width: 761px)");
    const home = row && { parent: row.parentNode, next: row.nextSibling };
    const floating = () => !!(row && speaker && wide.matches);
    const setMode = () => {
      if (!row || !speaker) return;
      if (wide.matches) { if (row.parentNode !== panel) panel.append(row); row.classList.add("float"); }
      else { if (row.parentNode !== home.parent) home.parent.insertBefore(row, home.next); row.classList.remove("float"); row.style.cssText = ""; }
    };
    const area = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const opacityOf = el => { let o = 1; for (let e = el; e && e.tagName.toLowerCase() !== "svg"; e = e.parentNode) { const v = e.getAttribute("opacity"); if (v !== null) o *= +v; } return o; };
    // k 段階めが終わった状態で，ほかの図形・文字にいちばん重ならない場所を選ぶ
    const place = (k, tNow) => {
      if (!floating()) return;
      const svg = panel.querySelector("svg"), P = panel.getBoundingClientRect(), S = svg.getBoundingClientRect();
      const all = [...svg.querySelectorAll("line,polyline,polygon,path,rect,circle,ellipse,text,image")].filter(e => e !== speaker && !e.closest("defs"));
      // この段階で変わったもの（出てきた・薄くなった図形）は，いま説明しているもの。薄くなっても吹き出しをかぶせない
      const before = new Map();
      if (k) { draw(steps[k - 1].start); all.forEach(e => before.set(e, opacityOf(e))); }
      draw(k ? steps[k - 1].end : 0);
      // 重なってはいけないもの：見えている図形・文字（文字は特に重く）と，この段階で変わったもの。それ以外の薄いもの（opacity ≦ 0.25）は重なってもよい
      const obst = all
        .map(e => ({ e, o: opacityOf(e), focus: before.has(e) && Math.abs(before.get(e) - opacityOf(e)) > 0.05 }))
        .filter(x => x.o > 0.25 || x.focus)
        .map(({ e, focus }) => {   // 重なりの重さ：この段階で変わったもの・文字 80，矢印などの小さい図形 12，棒・床などの大きい図形（背景）1
          const r = e.getBoundingClientRect(), tx = e.tagName.toLowerCase() === "text", m = focus ? 8 : 2;
          const big = r.width * r.height > 0.03 * S.width * S.height;
          return { r: { left: r.left - m, top: r.top - m, right: r.right + m, bottom: r.bottom + m, width: r.width + 2 * m, height: r.height + 2 * m }, w: focus ? 80 : tx ? 80 : big ? 1 : 12 };
        })
        .filter(o => o.r.width * o.r.height > 0 && o.r.width * o.r.height < 0.2 * S.width * S.height);
      const C = speaker.getBoundingClientRect();
      const head = { x: C.left + C.width * 0.5, y: C.top + C.height * 0.2 };
      // しっぽの辺：頭が吹き出しのどちら側にあるか（上下左右で一番はみ出している側）
      const sideOf = R => { const o = { "t-left": R.left - head.x, "t-right": head.x - R.right, "t-up": R.top - head.y, "t-down": head.y - R.bottom }; return Object.keys(o).reduce((a, b) => o[b] > o[a] ? b : a); };
      const Cin = { left: C.left - 12, right: C.right + 12, top: C.top - 4, bottom: C.bottom };   // キャラクターの体＋吹き出しのしっぽの長さ（しっぽが顔にかからないように。10 で先生から指摘）
      // 吹き出しの幅も 3 通り試す（せまい場所なら細長くして入れる）
      const W0 = Math.min(330, P.width * 0.42), g = 10;
      let best = null;
      [W0, W0 * 0.78, W0 * 0.6].forEach((W, wi) => {
        row.style.width = W + "px";
        const H = row.offsetHeight;
        // キャラクターのまわりを細かく調べて，重なりがいちばん少なく，キャラクターに近い場所を選ぶ
        const st = Math.max(8, P.width / 80);
        for (let x = C.left - W - 160; x <= C.right + 160; x += st) {
          for (let y = C.top - H - 120; y <= C.bottom + 40; y += st) {
            const X = Math.min(Math.max(x, P.left + 4), P.right - W - 4), Y = Math.min(Math.max(y, P.top + 4), P.bottom - H - 4);
            const R = { left: X, top: Y, right: X + W, bottom: Y + H };
            let sc = obst.reduce((s, o) => s + o.w * area(R, o.r), 0) + (area(R, Cin) > 0 ? 1e6 + 100 * area(R, Cin) : 0);   // キャラクターには絶対にかぶせない
            const dx = Math.max(0, C.left - R.right, R.left - C.right), dy = Math.max(0, C.top - R.bottom, R.top - C.bottom);
            const d = Math.hypot(dx, dy);
            sc += 60 * Math.max(0, d - g) + (d > g + 14 ? 1e7 : 0);   // キャラクターのすぐそば（すき間 24px 以内）に限る（離れるとしゃべっているように見えない）
            sc += wi * 1500;                                   // できれば広い吹き出し（読みやすい）
            // 自然な形：キャラクターの横に置き，しっぽは左右の辺の上のほう（頭の高さ）につける。上下に置くのはほかに場所がないとき
            const sd = sideOf(R);
            sc += sd === "t-up" || sd === "t-down" ? 25000 : 80 * Math.max(0, Math.abs(head.y - (R.top + 32)) - 10);
            if (!best || sc < best.sc) best = { sc, x: X, y: Y, R, W, H };
          }
        }
      });
      row.style.width = best.W + "px";
      const W = best.W, H = best.H;
      row.style.left = (best.x - P.left) + "px"; row.style.top = (best.y - P.top) + "px";
      // しっぽはキャラクターの頭のほうへ
      row.classList.remove("t-left", "t-right", "t-up", "t-down");
      // しっぽの辺は，頭が吹き出しのどちら側にあるかで決める（頭が下なら下の辺，左なら左の辺…。はみ出しの大きい向きを優先）
      const R = best.R, side = sideOf(R);
      row.classList.add(side); row.dataset.side = side;
      // しっぽは角の丸み（半径 12px）にかからないよう，端から 26px 以上はなす（角にかかると，しっぽが浮いて見える）
      const ty = Math.min(Math.max(head.y - R.top, 26), H - 26), tx = Math.min(Math.max(head.x - R.left, 28), W - 28);
      row.style.setProperty("--tail-y", ty + "px"); row.style.setProperty("--tail-x", tx + "px");
      draw(Math.min(tNow, dur));
    };
    const narrate = k => {
      if (!says.length || k === shownSay) return;
      shownSay = k; closed = false; row.classList.remove("closed");
      let cur = says[0];
      says.forEach(el => { if (+el.dataset.step <= k) cur = el; });   // その段階のセリフがなければ直前のもの
      says.forEach(el => el.classList.toggle("on", el === cur));
      const pose = cur.dataset.pose || "b";
      if (chara) chara.src = chara.src.replace(/[a-z]\.png(\?.*)?$/, pose + ".png");
      if (row && !floating()) row.className = row.className.replace(/pose-[a-z]/, "pose-" + pose);
      place(k, t);
    };
    // キャラクターが歩いているあいだは吹き出しを出さない（着いてから話す）
    const delayOf = k => speakDelays ? (speakDelays[k - 1] || 0) : speakDelay;
    const speaking = () => !floating() || cur === 0 || t >= steps[cur - 1].start + delayOf(cur);
    // 吹き出しは口（しっぽの側）からワイプで出す
    const WIPE = { "t-left": "inset(-40px 100% -40px -40px)", "t-right": "inset(-40px -40px -40px 100%)", "t-up": "inset(-40px -40px 100% -40px)", "t-down": "inset(100% -40px -40px -40px)" };   // -40px：影まで見えるように
    let wasSpeaking = false, wipedSay = -1;
    const wipeIn = () => {
      if (!row || reduce || closed) return;
      const side = floating() ? (row.dataset.side || "t-left") : "t-up";
      row.animate([{ clipPath: WIPE[side] }, { clipPath: "inset(-40px -40px -40px -40px)" }], { duration: 420, easing: "ease-out" });
    };
    let t = autoplay ? dur : 0, mode = "stop", target = 0, last = null, raf = 0;   // mode: stop / auto / step
    let cur = autoplay ? N : 0;                                 // いま何回目のクリックまで進んだか（0〜N）
    let touched = false;                         // 先生・生徒が操作したら，自動再生を勝手に始めない

    // 始まったクリックの数（t=0 は何も始まっていない。時間 0 の段階（薄くするだけ など）は開始時刻ちょうどで数える）
    const done = () => steps.filter(s => s.start < t || (t > 0 && s.start === t && s.end === s.start)).length;
    const render = () => {
      if (mode === "auto") cur = done();         // 自動再生中は時刻から数える
      draw(Math.min(t, dur));
      lis.forEach((li, i) => li.classList.toggle("on", i < cur));
      if (cnt) cnt.textContent = `${cur} / ${N}`;
      narrate(cur);
      if (row) {
        const sp = speaking();
        row.classList.toggle("walking", !sp);      // 歩いているあいだは，すぐに隠す（前のセリフを一瞬出さない）
        if (sp && (!wasSpeaking || wipedSay !== shownSay)) wipeIn();
        if (sp) wipedSay = shownSay;
        wasSpeaking = sp;
      }
      if (btn) { const p = mode === "auto"; btn.dataset.state = p ? "playing" : "paused"; btn.setAttribute("aria-label", p ? "一時停止" : "再生"); }
    };
    const loop = now => {
      const dt = last === null ? 0 : now - last; last = now;
      t += dt;
      if (mode === "auto" && t > dur + hold) t = 0;
      if (mode === "step" && t >= target) { t = target; mode = "stop"; }
      render();
      if (mode !== "stop") raf = requestAnimationFrame(loop); else last = null;
    };
    const run = m => { cancelAnimationFrame(raf); mode = m; last = null; render(); if (m !== "stop") raf = requestAnimationFrame(loop); };
    const stop = () => run("stop");

    const p = {
      box,
      next() {
        active = p; touched = true;
        if (mode === "auto") cur = done();
        if (cur > 0 && t < steps[cur - 1].end) { t = steps[cur - 1].end; return stop(); }   // 動いている途中なら，その段階を終わらせる
        if (cur >= N) return stop();
        cur += 1; t = steps[cur - 1].start; target = steps[cur - 1].end;
        if (reduce) { t = target; return stop(); }
        run("step");
      },
      prev() {
        active = p; touched = true;
        if (mode === "auto") cur = done();
        cur = Math.max(0, cur - 1);
        t = cur > 0 ? steps[cur - 1].end : 0;     // ひとつ前のクリックが終わった状態へ
        stop();
      },
      reset() { active = p; touched = true; t = 0; cur = 0; stop(); },
      toggle() { active = p; touched = true; if (mode === "auto") stop(); else { if (t >= dur) t = 0; run("auto"); } },
      autoStart() { if (touched) return; t = 0; run("auto"); },
    };
    box.querySelectorAll("[data-act]").forEach(b => b.addEventListener("click", e => {
      e.stopPropagation();
      const a = b.dataset.act; ({ play: p.toggle, next: p.next, prev: p.prev, reset: p.reset })[a]();
    }));
    // PC：図の上をマウスでクリックすると進む（スマホのタップでは進めない＝スワイプと区別）。吹き出しの上のクリックは除く
    panel.addEventListener("pointerup", e => { if (e.pointerType === "mouse" && e.button === 0 && !e.target.closest(".anim-narr")) p.next(); });
    // スマホ：左右のスワイプ（縦のスクロールはそのまま）
    let sx = null, sy = null;
    panel.addEventListener("touchstart", e => { const q = e.touches[0]; sx = q.clientX; sy = q.clientY; active = p; }, { passive: true });
    panel.addEventListener("touchend", e => {
      if (sx === null) return;
      const q = e.changedTouches[0], dx = q.clientX - sx, dy = q.clientY - sy; sx = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) (dx < 0 ? p.next : p.prev)();
    }, { passive: true });
    panel.style.touchAction = "pan-y";           // 横の動きはスワイプに使う
    box.addEventListener("pointerdown", () => { active = p; });

    setMode();
    render();                                    // 最初は完成形（autoplay: false のときは最初の状態）
    const replace = () => { setMode(); place(cur, t); render(); };
    wide.addEventListener("change", replace);
    window.addEventListener("resize", () => { clearTimeout(p._rz); p._rz = setTimeout(replace, 150); });
    players.push(p);
    if (autoplay && !reduce && "IntersectionObserver" in window) {
      let started = false;
      new IntersectionObserver(es => { if (!started && es[0].isIntersecting) { started = true; p.autoStart(); } }, { threshold: .4 }).observe(box);
    }
    return p;
  };

  // キーボード：いちばん見えているアニメーション（最後にさわったものが見えていればそれ）
  const visible = el => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)); };
  document.addEventListener("keydown", e => {
    if (e.altKey || e.ctrlKey || e.metaKey || /input|textarea|select/i.test(e.target.tagName)) return;
    const fwd = ["ArrowRight", "PageDown"].includes(e.key);      // PageDown/PageUp はプレゼン用リモコン
    const back = ["ArrowLeft", "PageUp"].includes(e.key);
    if (!fwd && !back) return;
    let p = active && visible(active.box) > 80 ? active : null;
    if (!p) { let best = 0; players.forEach(q => { const v = visible(q.box); if (v > best) { best = v; p = q; } }); if (best < 120) p = null; }
    if (!p) return;                              // 見えていなければ，ふつうのスクロールのまま
    e.preventDefault();
    (fwd ? p.next : p.prev)();
  });
})();
