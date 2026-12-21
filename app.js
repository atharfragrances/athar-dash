/* أثر — داش بورد شخصي. كل رقم بيتحسب من data/dashboard.json */
(function () {
  'use strict';

  var SEALED = 'dashboard.sealed.json';
  var S = { data: null, stale: false, screen: 'overview', taskFilter: 'all' };

  /* ---------- helpers ---------- */
  function ar(n) {
    if (n === null || n === undefined || n === '') return '—';
    return String(n).replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[+d]; });
  }
  function big(n) { return n === 0 ? 'صفر' : ar(n); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function unb64(str) {
    var s = atob(str), b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b;
  }
  function $(sel, root) { return (root || document).querySelector(sel); }

  /* ---------- crypto ---------- */
  async function deriveKey(pw, salt, iter) {
    var enc = new TextEncoder();
    var base = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: iter, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']
    );
  }
  async function decrypt(payload, pw) {
    var key = await deriveKey(pw, unb64(payload.salt), payload.iter);
    var plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(payload.iv) }, key, unb64(payload.ct));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  /* ---------- data ---------- */
  async function loadSealed() {
    var netErr = null;
    try {
      var res = await fetch(SEALED + '?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('http ' + res.status);
      var json = await res.json();
      try {
        var c = await caches.open('athar-data');
        c.put(SEALED, new Response(JSON.stringify(json), { headers: { 'Content-Type': 'application/json' } }));
      } catch (e) { /* cache optional */ }
      return { payload: json, stale: false };
    } catch (e) { netErr = e; }
    try {
      var cache = await caches.open('athar-data');
      var hit = await cache.match(SEALED);
      if (hit) return { payload: await hit.json(), stale: true };
    } catch (e) { /* ignore */ }
    throw netErr || new Error('no data');
  }

  /* ---------- derived numbers (all computed from the data) ---------- */
  function stats(d) {
    var t = d.tasks || [];
    var overdue = t.filter(function (x) { return x.ageHours >= 72; });
    var waiting = t.filter(function (x) { return x.owner === 'world'; });
    var working = t.filter(function (x) { return x.owner === 'agent' && x.ageHours < 72; });
    var mine = t.filter(function (x) { return x.owner === 'user'; });
    return {
      overdue: overdue, waiting: waiting, working: working, mine: mine, all: t,
      conv: d.store.today.sessions ? Math.round((d.store.today.addToCart / d.store.today.sessions) * 100) : null,
      postsToday: (d.content.todayPosts || []).length,
      postedToday: (d.content.todayPosts || []).filter(function (p) { return p.status === 'نزل'; }).length
    };
  }

  function nextPrayer(d) {
    var now = new Date();
    var mins = now.getHours() * 60 + now.getMinutes();
    var list = (d.life.prayers || []).filter(function (p) { return p.n !== 'الشروق'; });
    for (var i = 0; i < list.length; i++) {
      var parts = list[i].t.split(':');
      var m = (+parts[0]) * 60 + (+parts[1]);
      if (m > mins) return { p: list[i], inMin: m - mins };
    }
    var p0 = list[0].t.split(':');
    return { p: list[0], inMin: (24 * 60 - mins) + (+p0[0]) * 60 + (+p0[1]) };
  }
  function fmtMins(m) {
    var h = Math.floor(m / 60), mm = m % 60;
    if (h <= 0) return ar(mm) + ' دقيقة';
    return ar(h) + ' س ' + (mm ? ar(mm) + ' د' : '');
  }

  /* ---------- ui atoms ---------- */
  function stat(k, v, unit, cls) {
    return '<div class="stat ' + (cls || '') + '"><div class="k">' + esc(k) + '</div>' +
      '<div class="v">' + v + (unit ? '<small>' + esc(unit) + '</small>' : '') + '</div></div>';
  }
  function tile(key, label, v, unit, cls) {
    var on = S.taskFilter === key;
    return '<button class="stat tile ' + (cls || '') + (on ? ' on' : '') + '" data-filter="' + key + '" type="button" aria-pressed="' + (on ? 'true' : 'false') + '">' +
      '<div class="k">' + esc(label) + '</div>' +
      '<div class="v">' + v + (unit ? '<small>' + esc(unit) + '</small>' : '') + '</div></button>';
  }
  function statLink(label, v, unit, cls, attrs) {
    return '<button class="stat tile ' + (cls || '') + '" ' + attrs + ' type="button">' +
      '<div class="k">' + esc(label) + '<span class="chev">›</span></div>' +
      '<div class="v">' + v + (unit ? '<small>' + esc(unit) + '</small>' : '') + '</div></button>';
  }
  function row(o) {
    return '<div class="row">' + (o.num ? '<div class="num">' + esc(o.num) + '</div>' : '') +
      '<div class="body"><div class="t">' + esc(o.t) + '</div>' +
      (o.d ? '<div class="d">' + esc(o.d) + '</div>' : '') +
      (o.meta ? '<div class="meta">' + esc(o.meta) + '</div>' : '') + '</div></div>';
  }
  function sec(title, count) {
    return '<div class="sec"><h2>' + esc(title) + '</h2>' +
      (count != null ? '<span class="count">' + esc(count) + '</span>' : '') + '</div>';
  }

  /* ---------- screens ---------- */
  function screenOverview(d, k) {
    var np = nextPrayer(d);
    var st = d.store;
    var out = '';
    out += '<h1 class="greet">أهلاً ' + esc(d.meta.owner) + '</h1>';
    out += '<p class="greet-sub">آخر تحديث ' + esc((d.meta.updatedLabel.split('—')[1] || '').trim()) + '</p>';

    out += '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">' +
      '<div><div style="font-size:12px;color:var(--muted);margin-bottom:6px">حالة المتجر</div>' +
      '<div style="font-size:15px;font-weight:700">' + esc(st.statusLabel) + '</div></div>' +
      '<span class="pill gold"><span class="dot green"></span>شغّال</span></div></div>';

    out += sec('النهاردة في المتجر', 'حتى ' + st.today.asOf);
    out += '<div class="grid">' +
      statLink('طلبات', big(st.today.orders), 'طلب', 'gold', 'data-go="store"') +
      statLink('جلسات', ar(st.today.sessions), '', '', 'data-go="store"') +
      statLink('مشاهدة منتج', ar(st.today.productViews), '', '', 'data-go="store"') +
      statLink('إضافة للسلة', ar(st.today.addToCart), '', '', 'data-go="store"') +
      '</div>';

    out += '<div class="card flat" style="margin-top:10px"><div style="display:flex;justify-content:space-between;gap:8px;font-size:12.5px;color:var(--muted)">' +
      '<span>آخر ٧ أيام</span><span>حتى ' + esc(st.last7.asOf) + '</span></div>' +
      '<div style="display:flex;gap:10px;margin-top:10px;flex-wrap:wrap">' +
      '<button class="wk7" data-info="visits" type="button"><b>' + ar(st.last7.visits) + '</b><span>زيارة</span></button>' +
      '<button class="wk7" data-info="addToCart" type="button"><b>' + ar(st.last7.addToCart) + '</b><span>سلة</span></button>' +
      '<button class="wk7" data-info="checkouts" type="button"><b>' + ar(st.last7.checkouts) + '</b><span>بداية دفع</span></button>' +
      '<button class="wk7" data-info="orders" type="button"><b class="gold">' + big(st.last7.orders) + '</b><span>طلب</span></button>' +
      '</div></div>';

    out += sec('المهم النهاردة');
    out += '<div class="card"><div class="grid">' +
      statLink('متأخر', ar(k.overdue.length), 'مهمة', 'gold', 'data-go="tasks" data-filter="overdue"') +
      statLink('مستني رد', ar(k.waiting.length), 'مهمة', '', 'data-go="tasks" data-filter="waiting"') +
      statLink('شغّال', ar(k.working.length), 'مهمة', '', 'data-go="tasks" data-filter="working"') +
      statLink('معاك', ar(k.mine.length), 'مهمة', '', 'data-go="tasks" data-filter="mine"') +
      '</div><button class="btn plain" data-go="tasks" type="button" style="margin-top:12px">افتح المهام</button></div>';

    out += '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center">' +
      '<div><div style="font-size:12px;color:var(--muted)">الصلاة الجاية</div>' +
      '<div style="font-size:16px;font-weight:700;margin-top:4px">' + esc(np.p.n) + ' · ' + ar(np.p.t) + '</div></div>' +
      '<div style="text-align:left"><div style="font-size:12px;color:var(--muted)">فاضل</div>' +
      '<div style="font-size:16px;font-weight:700;margin-top:4px;color:var(--gold)">' + fmtMins(np.inMin) + '</div></div>' +
      '</div><div style="font-size:11px;color:var(--dim);margin-top:10px">' + esc(d.life.prayerPlace) + '</div></div>';

    out += sec('بوستات النهاردة', k.postedToday + ' من ' + k.postsToday + ' نزلوا');
    out += '<div class="card">' + (d.content.todayPosts || []).map(function (p) {
      var on = p.status === 'نزل';
      return row({
        t: p.kind + ' — ' + p.time,
        d: p.platforms.join(' · '),
        meta: '<span class="pill ' + (on ? 'green' : '') + '">' + esc(p.status) + '</span>'
      });
    }).join('') + '<div style="font-size:11.5px;color:var(--dim);margin-top:10px">' + esc(d.content.slots) + '</div></div>';

    return out;
  }

  function screenTasks(d, k) {
    var f = S.taskFilter || 'all';
    var out = '';
    out += '<h1 class="greet">المهام</h1><p class="greet-sub">' + ar(k.all.length) + ' مهمة مفتوحة — من قايمة المهام الحقيقية.</p>';
    out += '<div class="grid">' +
      tile('overdue', 'متأخر', ar(k.overdue.length), 'أكتر من ٣ أيام', 'gold') +
      tile('waiting', 'مستني رد', ar(k.waiting.length), 'من برّه') +
      tile('working', 'شغّال', ar(k.working.length), 'دلوقتي') +
      tile('mine', 'معاك', ar(k.mine.length), 'مستنية منك') +
      '</div>';

    function group(title, list, chip) {
      if (!list.length) return '';
      var html = sec(title, ar(list.length) + ' مهمة') + '<div class="card">';
      list.slice().sort(function (a, b) { return b.ageHours - a.ageHours; }).forEach(function (t) {
        var age = t.ageHours >= 24 ? ar(Math.floor(t.ageHours / 24)) + ' يوم' : ar(Math.max(1, Math.round(t.ageHours))) + ' ساعة';
        html += row({
          t: t.t, d: t.note,
          meta: '<span class="chip">' + esc(t.area) + '</span><span>' + age + '</span>' +
            (chip ? '<span class="chip">' + esc(chip) + '</span>' : '')
        });
      });
      return html + '</div>';
    }
    var GROUPS = [
      { id: 'overdue', title: 'متأخر', list: k.overdue, chip: '' },
      { id: 'waiting', title: 'مستني رد', list: k.waiting, chip: 'برّه' },
      { id: 'working', title: 'شغّال', list: k.working, chip: '' },
      { id: 'mine', title: 'معاك', list: k.mine, chip: 'مستنية منك' }
    ];
    var cur = GROUPS.filter(function (g) { return g.id === f; })[0];
    if (!cur && f !== 'all') { S.taskFilter = 'all'; f = 'all'; }
    if (cur) {
      out += '<div class="fbar"><span class="fchip">بتشوف: ' + esc(cur.title) + ' · ' + ar(cur.list.length) + '</span>' +
        '<button data-filter="all" type="button">اعرض الكل</button></div>';
    }
    GROUPS.forEach(function (g) {
      if (cur && g.id !== f) return;
      out += group(g.title, g.list, g.chip);
    });
    if (cur && !cur.list.length) {
      out += '<div class="card"><div style="font-size:12.5px;color:var(--muted);line-height:1.7">مفيش حاجة في «' + esc(cur.title) + '» دلوقتي.</div></div>';
    }
    return out;
  }

  function screenStore(d) {
    var st = d.store, wk = d.week || { days: [] };
    var out = '<h1 class="greet">المتجر</h1><p class="greet-sub">' + esc(st.statusLabel) + '</p>';
    out += '<div class="card"><div style="font-size:12.5px;color:var(--muted);line-height:1.7">' + esc(st.statusNote) + '</div></div>';
    out += sec('النهاردة', 'حتى ' + st.today.asOf);
    out += '<div class="grid">' +
      stat('طلبات', big(st.today.orders), 'طلب', 'gold') +
      stat('جلسات', ar(st.today.sessions)) +
      stat('مشاهدة منتج', ar(st.today.productViews)) +
      stat('إضافة للسلة', ar(st.today.addToCart)) +
      '</div>';
    out += '<div class="card flat" style="margin-top:10px"><div class="irow" style="border-bottom:0"><span>بداية دفع</span><b>' + ar(st.today.checkouts) + '</b></div></div>';
    out += sec('آخر ٧ أيام', 'حتى ' + st.last7.asOf);
    out += '<div class="card">' +
      '<div class="irow"><span>زيارة</span><b>' + ar(st.last7.visits) + '</b></div>' +
      '<div class="irow"><span>إضافة للسلة</span><b>' + ar(st.last7.addToCart) + '</b></div>' +
      '<div class="irow"><span>بداية دفع</span><b>' + ar(st.last7.checkouts) + '</b></div>' +
      '<div class="irow" style="border-bottom:0"><span>طلبات</span><b style="color:var(--gold)">' + big(st.last7.orders) + '</b></div></div>';
    out += sec('يوم بيوم');
    out += '<div class="card">' + (wk.days || []).map(function (x) {
      return '<div class="irow"><span>' + esc(x.d) +
        (x.note ? ' <span style="color:var(--dim);font-size:11px">· ' + esc(x.note) + '</span>' : '') +
        '</span><b>' + (x.sessions == null ? '—' : ar(x.sessions)) + '</b></div>';
    }).join('') + '</div>';
    out += sec('الطلبات', ar(st.ordersAllTime) + ' إجمالي');
    out += '<div class="card">' +
      '<div class="irow"><span>إجمالي الطلبات من الأول</span><b>' + ar(st.ordersAllTime) + '</b></div>' +
      '<div class="irow"><span>طلبات نشطة</span><b>' + ar(st.activeOrders || 0) + '</b></div>' +
      '<div class="irow" style="border-bottom:0"><span>طلبات ملغاة</span><b>' + ar(st.cancelledOrders || 0) + '</b></div>' +
      '</div>';
    out += '<div class="card" style="margin-top:10px">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px">' +
      '<div style="font-size:13px">آخر طلب: <b>' + esc(st.lastOrder.date) + '</b> — ' + ar(st.lastOrder.total) + ' ج.م</div>' +
      '<span class="pill">' + esc(st.lastOrder.status || '') + '</span></div>' +
      '<div style="font-size:11.5px;color:var(--dim);margin-top:8px;line-height:1.7">' + esc(st.lastOrder.note) + ' — الطلب لسه ظاهر في المنصة لأنها مفيهاش حذف.</div></div>';
    out += sec('اتصلح النهاردة', ar((st.fixes || []).length));
    out += '<div class="card">' + (st.fixes || []).map(function (f) {
      return row({ t: f.t, d: f.d, meta: '<span class="chip">' + esc(f.at) + '</span>' });
    }).join('') + '</div>';
    out += sec('مشاكل مفتوحة', ar((st.openIssues || []).length));
    out += '<div class="card">' + (st.openIssues || []).map(function (f) {
      return row({ t: f.t, d: f.d, meta: '<span class="pill">مفتوحة</span>' });
    }).join('') + '</div>';
    return out;
  }

  function screenProjects(d) {
    var cols = {}, order = [];
    (d.projects || []).forEach(function (p) {
      if (!cols[p.col]) { cols[p.col] = []; order.push(p.col); }
      cols[p.col].push(p);
    });
    var out = '<h1 class="greet">المشاريع</h1><p class="greet-sub">' + ar(d.projects.length) + ' مشروع — اسحب بصباعك تشوف الباقي.</p>';
    out += '<div class="kan">';
    order.forEach(function (c) {
      out += '<div class="kan-col"><h3><span>' + esc(c) + '</span><span>' + ar(cols[c].length) + '</span></h3>' +
        cols[c].map(function (p) {
          return '<div class="kcard"><div class="kt">' + esc(p.t) + '</div><div class="kd">' + esc(p.d) + '</div>' +
            '<div class="kd" style="color:var(--gold)">التالي: ' + esc(p.next) + '</div></div>';
        }).join('') + '</div>';
    });
    out += '</div>';
    out += sec('كروت المشاريع');
    out += (d.projects || []).map(function (p) {
      return '<div class="card"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center">' +
        '<div style="font-size:15px;font-weight:700">' + esc(p.t) + '</div>' +
        '<span class="pill ' + (p.col === 'شغّال' ? 'green' : '') + '">' + esc(p.col) + '</span></div>' +
        '<div style="font-size:12.5px;color:var(--muted);margin-top:8px;line-height:1.6">' + esc(p.d) + '</div>' +
        '<div style="font-size:12px;color:var(--gold);margin-top:8px">التالي: ' + esc(p.next) + '</div></div>';
    }).join('');
    return out;
  }

  function screenWeek(d) {
    var days = d.week.days || [];
    var max = Math.max.apply(null, days.map(function (x) { return x.sessions || 0; }).concat([1]));
    var out = '<h1 class="greet">الأسبوع</h1><p class="greet-sub">آخر ٧ أيام — اللي مش متسجل مكتوب «—» مش صفر.</p>';

    out += '<div class="card"><div class="bars">';
    days.forEach(function (x) {
      var h = x.sessions == null ? 8 : Math.max(6, Math.round((x.sessions / max) * 88));
      out += '<div class="bar ' + (x.sessions == null ? 'na' : '') + '">' +
        '<div class="val">' + (x.sessions == null ? '—' : ar(x.sessions)) + '</div>' +
        '<div class="fill" style="height:' + h + '%"></div>' +
        '<div class="lbl">' + esc(x.d.split(' ')[0]) + '</div></div>';
    });
    out += '</div><div style="font-size:11px;color:var(--dim)">جلسات المتجر في اليوم</div></div>';

    out += '<div class="card"><table class="tbl"><thead><tr><th>اليوم</th><th>جلسات</th><th>ملاحظة</th></tr></thead><tbody>' +
      days.map(function (x) {
        return '<tr><td>' + esc(x.d) + '</td><td class="n">' + ar(x.sessions) + '</td><td style="color:var(--dim)">' + esc(x.note || '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>';

    var t = d.week.totals;
    out += sec('إجمالي الأسبوع', 'حتى ' + t.asOf);
    out += '<div class="grid">' +
      stat('زيارة', ar(t.visits7)) + stat('سلة', ar(t.addToCart7)) +
      stat('بداية دفع', ar(t.checkouts7)) + stat('طلبات', big(t.orders7), '', 'gold') + '</div>';

    out += sec('كارت الأسبوع ١٠٨٠×١٣٥٠');
    out += '<div class="card wc-wrap"><canvas id="wc" class="wc" width="1080" height="1350"></canvas>' +
      '<button class="btn" id="wc-dl" type="button">نزّل الكارت</button>' +
      '<div style="font-size:11px;color:var(--dim);line-height:1.6">الكارت بيتولد من نفس الأرقام — مفيش أسماء ولا أرقام تليفون.</div></div>';
    return out;
  }

  function screenForget(d) {
    return '<h1 class="greet">حاجات ممكن تنساها</h1><p class="greet-sub">' + ar(d.reminders.length) + ' حاجة مفتوحة على وشك.</p>' +
      '<div class="card">' + d.reminders.map(function (r, i) {
        return row({ num: ar(i + 1), t: r.t, d: r.d });
      }).join('') + '</div>';
  }
  function screenFollow(d) {
    return '<h1 class="greet">المتابعات</h1><p class="greet-sub">' + ar(d.followups.length) + ' حاجة مستنية رد أو تأكيد.</p>' +
      '<div class="card">' + d.followups.map(function (f) {
        return row({ t: f.t, d: f.who, meta: '<span class="chip">' + esc(f.age) + '</span><span class="pill">' + esc(f.state) + '</span>' });
      }).join('') + '</div>';
  }
  function screenIdeas(d) {
    return '<h1 class="greet">أفكار</h1><p class="greet-sub">' + ar(d.ideas.length) + ' فكرة مسجّلة.</p>' +
      '<div class="card">' + d.ideas.map(function (x, i) {
        return row({ num: ar(i + 1), t: x.t, d: x.d });
      }).join('') + '</div>';
  }
  function screenActivity(d) {
    return '<h1 class="greet">سجل النشاط</h1><p class="greet-sub">آخر اللي اتعمل النهاردة.</p>' +
      '<div class="card">' + d.activity.map(function (a) {
        return row({ t: a.t, meta: '<span class="chip">' + esc(a.at) + '</span>' });
      }).join('') + '</div>';
  }
  function screenLife(d) {
    var out = '<h1 class="greet">الحياة</h1><p class="greet-sub">' + esc(d.life.cycle.label) + '</p>';
    out += '<div class="card"><div style="font-size:12px;color:var(--muted);margin-bottom:10px">مواقيت الصلاة — ' + esc(d.life.prayerPlace) + '</div>';
    out += d.life.prayers.map(function (p) {
      return '<div class="row"><div class="body"><div class="t">' + esc(p.n) + '</div></div>' +
        '<div style="font-variant-numeric:tabular-nums;font-weight:700;color:var(--gold)">' + ar(p.t) + '</div></div>';
    }).join('');
    out += '</div>';
    out += sec('يوم الدورة') + '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center">' +
      '<div style="font-size:14px">' + esc(d.life.cycle.label) + '</div>' +
      '<span class="pill">' + (d.life.cycle.phase ? esc(d.life.cycle.phase) : 'مش متسجل') + '</span></div>' +
      (d.life.cycle.phase ? '' : '<div style="font-size:11.5px;color:var(--dim);margin-top:10px;line-height:1.6">قولي إنت في يوم كام في الدورة وأنا أثبتها هنا.</div>') +
      '</div>';
    out += sec('الأهداف') + '<div class="card">' + d.life.goals.map(function (g) {
      return row({ t: g.t, meta: '<span class="pill">' + (g.v == null ? '—' : esc(g.v)) + '</span>' });
    }).join('') + '</div>';
    return out;
  }

  /* ---------- week card ---------- */
  function roundRect(x, l, t, w, h, r) {
    x.beginPath();
    x.moveTo(l + r, t); x.lineTo(l + w - r, t); x.quadraticCurveTo(l + w, t, l + w, t + r);
    x.lineTo(l + w, t + h - r); x.quadraticCurveTo(l + w, t + h, l + w - r, t + h);
    x.lineTo(l + r, t + h); x.quadraticCurveTo(l, t + h, l, t + h - r);
    x.lineTo(l, t + r); x.quadraticCurveTo(l, t, l + r, t); x.closePath();
  }
  function drawWeekCard(d) {
    var c = document.getElementById('wc');
    if (!c) return;
    var x = c.getContext('2d');
    var W = 1080, H = 1350;
    var g = x.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#111014'); g.addColorStop(.55, '#0b0b0e'); g.addColorStop(1, '#141017');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    var rg = x.createRadialGradient(W * .85, 0, 40, W * .85, 0, 700);
    rg.addColorStop(0, 'rgba(220,180,106,.20)'); rg.addColorStop(1, 'rgba(220,180,106,0)');
    x.fillStyle = rg; x.fillRect(0, 0, W, H);
    x.direction = 'rtl'; x.textAlign = 'right';

    x.fillStyle = '#dcb46a'; x.font = '700 34px "Segoe UI",Tahoma,sans-serif';
    x.fillText('أثر', W - 80, 130);
    x.fillStyle = '#f4f1ea'; x.font = '800 76px "Segoe UI",Tahoma,sans-serif';
    x.fillText('أرقام الأسبوع', W - 80, 235);
    x.fillStyle = '#98939f'; x.font = '400 30px "Segoe UI",Tahoma,sans-serif';
    x.fillText(d.meta.updatedLabel.split('—')[0].trim(), W - 80, 295);

    var t = d.week.totals;
    var cells = [['زيارة', t.visits7], ['سلة', t.addToCart7], ['بداية دفع', t.checkouts7], ['طلبات', t.orders7]];
    var cw = 430, ch = 250, gap = 40, x0 = W - 80;
    cells.forEach(function (cell, i) {
      var col = i % 2, rw = Math.floor(i / 2);
      var left = x0 - (col + 1) * cw - col * gap;
      var top = 390 + rw * (ch + gap);
      x.fillStyle = 'rgba(255,255,255,.045)';
      roundRect(x, left, top, cw, ch, 36); x.fill();
      x.strokeStyle = 'rgba(220,180,106,.22)'; x.lineWidth = 2;
      roundRect(x, left, top, cw, ch, 36); x.stroke();
      x.textAlign = 'right';
      x.fillStyle = i === 3 ? '#dcb46a' : '#f4f1ea';
      x.font = '800 110px "Segoe UI",Tahoma,sans-serif';
      x.fillText(big(cell[1]), left + cw - 44, top + 155);
      x.fillStyle = '#98939f'; x.font = '500 32px "Segoe UI",Tahoma,sans-serif';
      x.fillText(cell[0], left + cw - 44, top + 210);
    });

    var fy = 390 + 2 * (ch + gap) + 70;
    var fb = d.content.week.facebook;
    x.textAlign = 'right'; x.fillStyle = '#f4f1ea'; x.font = '700 40px "Segoe UI",Tahoma,sans-serif';
    x.fillText('فيسبوك ' + ar(fb.views) + ' مشاهدة · ' + ar(fb.newFollowers) + ' فولو جديد', W - 80, fy);
    x.fillStyle = '#98939f'; x.font = '400 30px "Segoe UI",Tahoma,sans-serif';
    x.fillText('من أول ما بدأنا من صفر', W - 80, fy + 50);

    x.strokeStyle = 'rgba(255,255,255,.08)'; x.beginPath(); x.moveTo(80, H - 180); x.lineTo(W - 80, H - 180); x.stroke();
    x.fillStyle = '#6d6875'; x.font = '400 28px "Segoe UI",Tahoma,sans-serif';
    x.fillText('أرقام من لوحة المتجر · أثر', W - 80, H - 110);
  }

  /* ---------- shell ---------- */
  var TABS = [
    { id: 'overview', label: 'نظرة', ic: '◎' },
    { id: 'tasks', label: 'مهام', ic: '☑' },
    { id: 'projects', label: 'مشاريع', ic: '▤' },
    { id: 'week', label: 'أسبوع', ic: '▮' },
    { id: 'more', label: 'المزيد', ic: '⋯' }
  ];
  var MORE = [
    { id: 'store', label: 'المتجر', ic: '◈' },
    { id: 'forget', label: 'حاجات ممكن تنساها', ic: '✳' },
    { id: 'follow', label: 'المتابعات', ic: '⇄' },
    { id: 'ideas', label: 'أفكار', ic: '✦' },
    { id: 'activity', label: 'سجل النشاط', ic: '≡' },
    { id: 'life', label: 'الحياة', ic: '☾' }
  ];

  function renderTabs() {
    $('#tabbar').innerHTML = TABS.map(function (t) {
      var on = (t.id === S.screen) || (t.id === 'more' && MORE.some(function (m) { return m.id === S.screen; }));
      return '<button class="tab ' + (on ? 'on' : '') + '" data-go="' + t.id + '" type="button">' +
        '<span class="ic">' + t.ic + '</span><span>' + t.label + '</span></button>';
    }).join('');
  }

  function render() {
    var d = S.data, k = stats(d), html = '';
    switch (S.screen) {
      case 'tasks': html = screenTasks(d, k); break;
      case 'store': html = screenStore(d); break;
      case 'projects': html = screenProjects(d); break;
      case 'week': html = screenWeek(d); break;
      case 'forget': html = screenForget(d); break;
      case 'follow': html = screenFollow(d); break;
      case 'ideas': html = screenIdeas(d); break;
      case 'activity': html = screenActivity(d); break;
      case 'life': html = screenLife(d); break;
      default: html = screenOverview(d, k);
    }
    $('#view').innerHTML = html;
    renderTabs();
    $('#today-label').textContent = d.meta.hijri;
    var stale = $('#stale');
    if (S.stale) {
      stale.hidden = false;
      stale.textContent = 'بيانات قديمة — آخر تحديث ' + d.meta.updatedLabel + '. النت مقطوع، والأرقام دي مش لحظية.';
    } else stale.hidden = true;
    if (S.screen === 'week') {
      drawWeekCard(d);
      var btn = $('#wc-dl');
      if (btn) btn.onclick = function () {
        var c = document.getElementById('wc');
        c.toBlob(function (blob) {
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'athar-week.png';
          document.body.appendChild(a); a.click(); a.remove();
        }, 'image/png');
      };
    }
    window.scrollTo(0, 0);
  }

  function go(id) {
    if (id === 'more') { openSheet(); return; }
    S.screen = id; location.hash = '#/' + id; closeSheet(); render();
  }
  function openSheet() {
    $('#sheet').hidden = false;
    $('#sheet-card').innerHTML = '<h3>المزيد</h3>' + MORE.map(function (m) {
      return '<button class="sheet-item" data-go="' + m.id + '" type="button" style="width:100%;text-align:right;border:0">' +
        '<span class="ic">' + m.ic + '</span><span>' + m.label + '</span></button>';
    }).join('') + '<button class="sheet-item" data-close="1" type="button" style="width:100%;text-align:right;border:0;color:var(--dim)">إغلاق</button>';
  }
  function closeSheet() { $('#sheet').hidden = true; }
  function openInfo(key) {
    var d = S.data; if (!d) return;
    var st = d.store, wk = d.week || { days: [] };
    var map = {
      visits: { t: 'زيارة — آخر ٧ أيام', v: ar(st.last7.visits), src: 'إجمالي آخر ٧ أيام لحد ' + st.last7.asOf + '. الرقم من تحليل المتجر.' },
      addToCart: { t: 'إضافة للسلة — آخر ٧ أيام', v: ar(st.last7.addToCart), src: 'إجمالي آخر ٧ أيام لحد ' + st.last7.asOf + '. النهاردة لوحده ' + ar(st.today.addToCart) + '.' },
      checkouts: { t: 'بداية دفع — آخر ٧ أيام', v: ar(st.last7.checkouts), src: 'إجمالي آخر ٧ أيام لحد ' + st.last7.asOf + '. النهاردة لوحده ' + ar(st.today.checkouts) + '.' },
      orders: { t: 'طلبات — آخر ٧ أيام', v: big(st.last7.orders), src: 'إجمالي آخر ٧ أيام لحد ' + st.last7.asOf + '. آخر طلب حقيقي ' + st.lastOrder.date + ' — ' + ar(st.lastOrder.total) + ' ج.م (' + esc(st.lastOrder.note) + ').' }
    };
    var m = map[key]; if (!m) return;
    var rows = (wk.days || []).map(function (x) {
      return '<div class="irow"><span>' + esc(x.d) + '</span><b>' + (x.sessions == null ? '—' : ar(x.sessions)) + '</b></div>';
    }).join('');
    $('#sheet').hidden = false;
    $('#sheet-card').innerHTML = '<h3>' + esc(m.t) + '</h3>' +
      '<div class="ibig">' + m.v + '</div>' +
      '<div class="isrc">' + esc(m.src) + '</div>' +
      '<div class="isub">الزيارات يوم بيوم</div>' + rows +
      '<button class="sheet-item" data-close="1" type="button" style="width:100%;text-align:right;border:0;color:var(--dim);margin-top:10px">إغلاق</button>';
  }

  /* ---------- unlock ---------- */
  async function unlock(pw) {
    var msg = $('#lock-msg');
    msg.className = 'lock-msg'; msg.textContent = 'بفتح…';
    try {
      var res = await loadSealed();
      var data = await decrypt(res.payload, pw);
      S.data = data; S.stale = res.stale;
      $('#lock').hidden = true; $('#app').hidden = false; $('#boot').hidden = true;
      var want = location.hash.replace('#/', '');
      S.screen = TABS.concat(MORE).some(function (t) { return t.id === want; }) ? want : 'overview';
      render();
    } catch (e) {
      msg.textContent = 'كلمة السر غلط، أو البيانات مش موجودة.';
    }
  }

  /* ---------- boot ---------- */
  function wire() {
    document.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-go]');
      if (b) {
        if (b.hasAttribute('data-filter')) S.taskFilter = b.getAttribute('data-filter');
        go(b.getAttribute('data-go'));
        return;
      }
      var fb = ev.target.closest('[data-filter]');
      if (fb) { S.taskFilter = fb.getAttribute('data-filter'); render(); return; }
      var ib = ev.target.closest('[data-info]');
      if (ib) { openInfo(ib.getAttribute('data-info')); return; }
      if (ev.target.closest('[data-close]') || ev.target.id === 'sheet') closeSheet();
    });
    $('#lock-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var v = $('#pw').value;
      if (v) unlock(v);
    });
    $('#lock-btn').addEventListener('click', function () {
      S.data = null; $('#app').hidden = true; $('#lock').hidden = false;
      $('#pw').value = ''; $('#lock-msg').textContent = '';
    });
    window.addEventListener('online', function () { if (S.data) { S.stale = false; render(); } });
    window.addEventListener('offline', function () { if (S.data) { S.stale = true; render(); } });
  }

  function boot() {
    wire();
    $('#boot').hidden = true;
    $('#lock').hidden = false;
    try { $('#pw').focus(); } catch (e) {}
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
