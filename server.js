const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const TASHEH_PIN = process.env.TASHEH_PIN || '1234';
const HOUR_MS = 60 * 60 * 1000;

app.use(express.json());
app.use('/images', express.static(path.join(__dirname, 'public', 'images')));

const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

const VISITORS = [
  { id: 'loul', name: 'لول', photo: '/images/loul.jpg' },
  { id: 'mouneef', name: 'منيف', photo: '/images/mouneef.jpg' },
  { id: 'fofo', name: 'فوفو', photo: '/images/fofo.jpg' },
  { id: 'malhoum', name: 'ملهوم', photo: '/images/malhoum.jpg' },
  { id: 'jad', name: 'جاد', photo: '/images/jad.jpg' }
];

const MOODS = [
  { id: 'tired', emoji: '🤒', label: 'تعبان ومو طايق حدا', quote: 'تعبان ومو طايق حدا، ساعة وحدة وبتنقلع، ولا تقرب بالشوكولا!' },
  { id: 'angry_choco', emoji: '🤬', label: 'عصبي من سيرة الشوكولا', quote: 'يا ويلو يلي بجيب شوكولا! يلي بجيب شوكولا رح ينطرد عالناشف وما يفوت!' },
  { id: 'chill', emoji: '☕', label: 'رايق شوي بس عالوقت', quote: 'رايق شوي اليوم، تفضل اقعد بس عينك عالساعة، دقيقة زيادة ما في!' }
];

const CHOCO_WARNINGS = [
  'يا ويلو يلي بجيب شوكولا! تشة عم يقلك ارجع من مطرح ما جيت ولا تفرجيني وشك!',
  'ولك قلنالك مية مرة ممنوع الشوكولا! شيلها من وشي قبل ما أرميك من الشباك!',
  'جهاز كشف الشوكولا صفّر! يا ويلو يلي بجيب شوكولا، ممنوع الدخول منعاً باتاً!',
  'تشة مريض وعم يقلك: شوكولا ما بدي! جيب شوربة أو خليك برا الباب!'
];

function createInitialState() {
  return {
    moodId: 'tired',
    chocoBanner: 'تحذير رسمي من تشة: يا ويلو يلي بجيب شوكولا! يلي بجيب شوكولا رح ينطرد من عالباب قبل ما يسلم!',
    claims: {}, // { visitorId: { deviceId, claimedAt } }
    activeVisit: null, // { visitorId, giftLabel, endTime, totalSec, kicked, kickReason }
    lastEviction: null, // { id, visitorId, title, msg, at }
    stats: { visits: 0, chocoAttempts: 0, kicks: 0 },
    visitorHistory: {
      loul: { visits: 0, chocoTries: 0, lastStatus: 'لسا ما زار' },
      mouneef: { visits: 0, chocoTries: 0, lastStatus: 'لسا ما زار' },
      fofo: { visits: 0, chocoTries: 0, lastStatus: 'لسا ما زار' },
      malhoum: { visits: 0, chocoTries: 0, lastStatus: 'لسا ما زار' },
      jad: { visits: 0, chocoTries: 0, lastStatus: 'لسا ما زار' }
    },
    logs: []
  };
}

let state = createInitialState();

function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      const fresh = createInitialState();
      state = { ...fresh, ...parsed, visitorHistory: { ...fresh.visitorHistory, ...(parsed.visitorHistory || {}) } };
    }
  } catch (err) {
    console.error('Failed to load state:', err.message);
  }
}

function saveState() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to save state:', err.message);
  }
}

function addLog(text, type = 'info') {
  const time = new Date().toLocaleTimeString('ar-SY', { hour: '2-digit', minute: '2-digit' });
  state.logs.unshift({ time, text, type });
  if (state.logs.length > 40) state.logs.pop();
}

function getVisitor(id) {
  return VISITORS.find((v) => v.id === id);
}

function checkTimerExpiry() {
  if (!state.activeVisit) return;
  const remainingMs = state.activeVisit.endTime - Date.now();
  if (remainingMs <= 0) {
    const v = getVisitor(state.activeVisit.visitorId);
    const name = v ? v.name : 'الزائر';
    state.visitorHistory[state.activeVisit.visitorId].lastStatus = 'طلع بعد ما خلصت ساعتو';
    state.lastEviction = {
      id: Date.now(),
      visitorId: state.activeVisit.visitorId,
      title: `خلصت ساعتك يا ${name}!`,
      msg: `يلا ${name} لازم ينقلع! اطلع لبرا يا زلمة خلصت ساعتك، تشة بدو يرتاح!`,
      at: Date.now()
    };
    addLog(`🚨 خلصت ساعة ${name} — طلع إنذار الانقلاع لبرا!`, 'danger');
    state.activeVisit = null;
    saveState();
  }
}

loadState();

// Separate Pages: Visitors at "/" and Tasheh ONLY at "/tasheh"
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'visitor.html'));
});

app.get('/tasheh', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'tasheh.html'));
});

// Public state endpoint (never exposes raw deviceIds of other users)
app.get('/api/state', (req, res) => {
  checkTimerExpiry();
  const deviceId = req.query.deviceId || '';
  const claimedMap = {};
  let myCharacterId = null;
  for (const [vid, info] of Object.entries(state.claims)) {
    claimedMap[vid] = true;
    if (deviceId && info.deviceId === deviceId) {
      myCharacterId = vid;
    }
  }

  let activeVisitPublic = null;
  if (state.activeVisit) {
    activeVisitPublic = {
      visitorId: state.activeVisit.visitorId,
      giftLabel: state.activeVisit.giftLabel,
      remainingSec: Math.max(0, Math.ceil((state.activeVisit.endTime - Date.now()) / 1000)),
      totalSec: state.activeVisit.totalSec
    };
  }

  res.json({
    visitors: VISITORS,
    moods: MOODS,
    moodId: state.moodId,
    chocoBanner: state.chocoBanner,
    claimedMap,
    myCharacterId,
    activeVisit: activeVisitPublic,
    lastEviction: state.lastEviction,
    stats: state.stats,
    visitorHistory: state.visitorHistory,
    logs: state.logs
  });
});

// Claim a character permanently for this phone/device
app.post('/api/claim', (req, res) => {
  const { visitorId, deviceId } = req.body || {};
  if (!visitorId || !deviceId || !getVisitor(visitorId)) {
    return res.status(400).json({ error: 'بيانات غير صالحة' });
  }

  // Check if this device already claimed another character
  for (const [vid, info] of Object.entries(state.claims)) {
    if (info.deviceId === deviceId && vid !== visitorId) {
      const existing = getVisitor(vid);
      return res.status(403).json({
        error: `جهازك مثبّت مسبقاً على «${existing.name}»، ما بتقدر تغيّر شخصيتك!`
      });
    }
  }

  // Check if this character is already claimed by another device
  if (state.claims[visitorId] && state.claims[visitorId].deviceId !== deviceId) {
    return res.status(409).json({
      error: `شخصية «${getVisitor(visitorId).name}» محجوزة على جهاز تاني! اختار شخصيتك الحقيقية.`
    });
  }

  state.claims[visitorId] = { deviceId, claimedAt: Date.now() };
  addLog(`📱 تم تثبيت شخصية «${getVisitor(visitorId).name}» على موبايلو.`, 'info');
  saveState();
  res.json({ ok: true, visitorId });
});

// Visitor enters the room (must match claimed deviceId)
app.post('/api/enter', (req, res) => {
  checkTimerExpiry();
  const { visitorId, deviceId, giftId, giftLabel } = req.body || {};
  if (!visitorId || !deviceId || !state.claims[visitorId] || state.claims[visitorId].deviceId !== deviceId) {
    return res.status(403).json({ error: 'هاد الجهاز غير مصرح إلو بهالشخصية!' });
  }
  if (giftId === 'chocolate') {
    state.stats.chocoAttempts += 1;
    state.visitorHistory[visitorId].chocoTries += 1;
    state.visitorHistory[visitorId].lastStatus = 'انكمش عم يهرّب شوكولا 🍫🚨';
    const v = getVisitor(visitorId);
    const msg = CHOCO_WARNINGS[Math.floor(Math.random() * CHOCO_WARNINGS.length)];
    addLog(`🚨 ${v.name} حاول يفوت ومعو شوكولا! تشة شحطو عالباب!`, 'danger');
    saveState();
    return res.status(400).json({ banned: true, error: msg });
  }
  if (state.activeVisit) {
    const inside = getVisitor(state.activeVisit.visitorId);
    return res.status(409).json({ error: `استنى دورك! ${inside.name} لسا قاعد جوا عند تشة.` });
  }

  const v = getVisitor(visitorId);
  state.activeVisit = {
    visitorId,
    giftLabel: giftLabel || 'إيدو فاضية',
    endTime: Date.now() + HOUR_MS,
    totalSec: 3600
  };
  state.stats.visits += 1;
  state.visitorHistory[visitorId].visits += 1;
  state.visitorHistory[visitorId].lastStatus = 'قاعد عند تشة هلق';
  addLog(`🚪 فات ${v.name} لعند تشة (جايب: ${state.activeVisit.giftLabel}) — بلّشت الساعة!`, 'info');
  saveState();
  res.json({ ok: true });
});

// Visitor leaves voluntarily
app.post('/api/leave', (req, res) => {
  checkTimerExpiry();
  const { visitorId, deviceId } = req.body || {};
  if (!state.activeVisit || state.activeVisit.visitorId !== visitorId) {
    return res.status(400).json({ error: 'إنت مو جوا الغرفة حالياً' });
  }
  if (!state.claims[visitorId] || state.claims[visitorId].deviceId !== deviceId) {
    return res.status(403).json({ error: 'غير مصرح' });
  }
  const v = getVisitor(visitorId);
  state.visitorHistory[visitorId].lastStatus = 'طلع بكرامتو قبل ما ينطرد';
  addLog(`👋 طلع ${v.name} لحالو قبل ما تخلص ساعتو.`, 'info');
  state.activeVisit = null;
  saveState();
  res.json({ ok: true });
});

// Tasheh PIN verification middleware
function requireTashehPin(req, res, next) {
  const pin = req.headers['x-tasheh-pin'] || (req.body && req.body.pin);
  if (String(pin) !== String(TASHEH_PIN)) {
    return res.status(401).json({ error: 'رمز تشة السري غلط!' });
  }
  next();
}

app.post('/api/tasheh/verify', requireTashehPin, (req, res) => {
  res.json({ ok: true });
});

app.post('/api/tasheh/action', requireTashehPin, (req, res) => {
  checkTimerExpiry();
  const { action, moodId, visitorId } = req.body || {};

  if (action === 'kick') {
    if (!state.activeVisit) return res.status(400).json({ error: 'ما في حدا جوا' });
    const v = getVisitor(state.activeVisit.visitorId);
    state.stats.kicks += 1;
    state.visitorHistory[v.id].lastStatus = 'انطرد من تشة فوراً 🤬';
    state.lastEviction = {
      id: Date.now(),
      visitorId: v.id,
      title: `انطردت يا ${v.name}!`,
      msg: `يلا ${v.name} لازم ينقلع! تشة كبس زر الطرد الفوري — اطلع لبرا هلق!`,
      at: Date.now()
    };
    addLog(`🤬 تشة طرد ${v.name} لبرا قبل ما تخلص ساعتو!`, 'danger');
    state.activeVisit = null;
  } else if (action === 'deduct') {
    if (!state.activeVisit) return res.status(400).json({ error: 'ما في حدا جوا' });
    const v = getVisitor(state.activeVisit.visitorId);
    state.activeVisit.endTime = Math.max(Date.now() + 1000, state.activeVisit.endTime - 10 * 60 * 1000);
    addLog(`✂️ تشة خصم 10 دقايق من وقت ${v.name} عشان عم يحكي كتير!`, 'warn');
  } else if (action === 'extend') {
    if (!state.activeVisit) return res.status(400).json({ error: 'ما في حدا جوا' });
    const v = getVisitor(state.activeVisit.visitorId);
    state.activeVisit.endTime += 5 * 60 * 1000;
    state.activeVisit.totalSec += 300;
    addLog(`⏳ تشة كرّم ${v.name} ومدّدلو 5 دقايق زيادة.`, 'info');
  } else if (action === 'choco_warn') {
    const msg = CHOCO_WARNINGS[Math.floor(Math.random() * CHOCO_WARNINGS.length)];
    state.chocoBanner = `تحذير عاجل من تشة: ${msg}`;
    addLog('📢 تشة أرسل تعميم عاجل للشلة: ممنوع الشوكولا!', 'danger');
  } else if (action === 'set_mood' && moodId) {
    state.moodId = moodId;
  } else if (action === 'release_claim' && visitorId) {
    if (state.claims[visitorId]) {
      delete state.claims[visitorId];
      addLog(`🔓 تشة فك قفل جهاز «${getVisitor(visitorId).name}».`, 'warn');
    }
  } else if (action === 'reset_all') {
    state = createInitialState();
    addLog('🔄 تشة صفّر النظام بالكامل.', 'info');
  } else {
    return res.status(400).json({ error: 'أمر غير معروف' });
  }

  saveState();
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`Tasheh Visitor System running on port ${PORT}`);
  console.log(`Visitors URL: http://localhost:${PORT}/`);
  console.log(`Tasheh Private URL: http://localhost:${PORT}/tasheh (PIN: ${TASHEH_PIN})`);
});
