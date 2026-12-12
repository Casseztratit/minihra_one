import { FIREBASE_CONFIG } from "./firebase-config.js";

// ==========================================
// 1. DATOVÁ VRSTVA (Firebase + Lokální test)
// ==========================================
let dbRef = null;
let dbRunTransaction = null;
let dbOnValue = null;
let dbGet = null;
let dbSet = null;
let unsubscribeRoom = null;

const bc = new BroadcastChannel("vanocni_hra_sync");

async function initBackend() {
  if (!FIREBASE_CONFIG) return;
  const { initializeApp } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js");
  const { getDatabase, ref, runTransaction, onValue, get, set } = await import(
    "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js"
  );
  const app = initializeApp(FIREBASE_CONFIG);
  const db = getDatabase(app);
  dbRef = (path) => ref(db, path);
  dbRunTransaction = runTransaction;
  dbOnValue = onValue;
  dbGet = get;
  dbSet = set;
}

async function getRoom(code) {
  if (dbRef) {
    const snap = await dbGet(dbRef(`rooms/${code}`));
    return snap.exists() ? snap.val() : null;
  }
  const raw = localStorage.getItem(`room_${code}`);
  return raw ? JSON.parse(raw) : null;
}

async function saveRoom(code, room) {
  if (dbRef) {
    await dbSet(dbRef(`rooms/${code}`), room);
    return;
  }
  localStorage.setItem(`room_${code}`, JSON.stringify(room));
  bc.postMessage({ code });
}

async function updateRoom(code, updaterFn) {
  if (!code) return;
  if (dbRef) {
    await dbRunTransaction(dbRef(`rooms/${code}`), (current) => {
      if (!current) return current;
      return updaterFn(current);
    });
    return;
  }
  const current = await getRoom(code);
  if (!current) return;
  const updated = updaterFn(current);
  if (updated) await saveRoom(code, updated);
}

function subscribeRoom(code, callback) {
  if (unsubscribeRoom) {
    unsubscribeRoom();
    unsubscribeRoom = null;
  }

  if (dbRef) {
    unsubscribeRoom = dbOnValue(dbRef(`rooms/${code}`), (snap) => {
      if (snap.exists()) {
        callback(snap.val());
      } else {
        clearSession();
      }
    });
    return;
  }

  const handler = async () => {
    const r = await getRoom(code);
    if (r) callback(r);
  };
  const onBcMessage = (e) => {
    if (e.data?.code === code) handler();
  };
  const onStorage = (e) => {
    if (e.key === `room_${code}`) handler();
  };

  bc.addEventListener("message", onBcMessage);
  window.addEventListener("storage", onStorage);
  unsubscribeRoom = () => {
    bc.removeEventListener("message", onBcMessage);
    window.removeEventListener("storage", onStorage);
  };
  handler();
}

// ==========================================
// 2. STAV LOKÁLNÍHO HRÁČE A ČASOVAČE
// ==========================================
const state = {
  roomCode: localStorage.getItem("vh_roomCode") || null,
  playerId: localStorage.getItem("vh_playerId") || null,
  room: null,
  pendingQrStation: new URLSearchParams(window.location.search).get("station")?.toUpperCase() || null,

  // Lokální průběh stanoviště
  activeStationId: null,
  questionIndex: 0,
  currentSelection: null,
  stationResults: [],
  stationPenalty: 0,
  stationDeductedLive: 0,
  hintUsedForCurrentQ: false,
  isSubmittingQuestion: false,
  stationTimerInterval: null,
  stationSecondsLeft: 0,

  // Lokální časovače duelů & hry
  gameTimerInterval: null,
  acceptTimerInterval: null,
  acceptDuelId: null,
  activeBetDuelId: null,
  duelGuessInterval: null,
  activeGuessDuelId: null,
  qrScanner: null
};

const $ = (id) => document.getElementById(id);

function showScreen(screenId) {
  document.querySelectorAll(".screen").forEach((el) => el.classList.remove("active"));
  $(screenId).classList.add("active");
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = String(Math.floor(s / 60)).padStart(2, "0");
  const r = String(s % 60).padStart(2, "0");
  return `${m}:${r}`;
}

function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function generateId() {
  return "p_" + Math.random().toString(36).substring(2, 10);
}

// ==========================================
// 3. PŘIHLÁŠENÍ, ZALOŽENÍ A ČEKÁRNA
// ==========================================
let targetPlayers = 20;
$("btn-players-minus").onclick = () => {
  if (targetPlayers > 2) targetPlayers--;
  $("create-players-count").textContent = targetPlayers;
};
$("btn-players-plus").onclick = () => {
  if (targetPlayers < 40) targetPlayers++;
  $("create-players-count").textContent = targetPlayers;
};
$("btn-goto-create").onclick = () => {
  $("create-error").textContent = "";
  showScreen("screen-create");
};
$("btn-back-landing").onclick = () => {
  $("landing-error").textContent = "";
  showScreen("screen-landing");
};

$("btn-create-room").onclick = async () => {
  $("create-error").textContent = "";
  const name = $("create-name").value.trim();
  if (!name) {
    $("create-error").textContent = "Zadej svou přezdívku.";
    return;
  }
  const code = generateRoomCode();
  const playerId = generateId();
  const durationMin = parseInt($("create-duration").value, 10);

  const room = {
    code,
    founderId: playerId,
    maxPlayers: targetPlayers,
    durationMin,
    status: "waiting", // waiting | playing | finished
    startedAt: null,
    usedDuelQuestions: [],
    duels: {},
    players: {
      [playerId]: {
        id: playerId,
        name,
        points: 0,
        stationPoints: 0,
        status: "free", // free | station | duel
        completedStations: {},
        sentDuelId: null,
        receivedDuelId: null,
        finishedAt: null
      }
    }
  };

  await saveRoom(code, room);
  enterSession(code, playerId);
};

$("btn-join-room").onclick = async () => {
  $("landing-error").textContent = "";
  const code = $("join-code").value.trim().toUpperCase();
  const name = $("join-name").value.trim();
  if (!code || !name) {
    $("landing-error").textContent = "Vyplň kód místnosti i přezdívku.";
    return;
  }
  const room = await getRoom(code);
  if (!room) {
    $("landing-error").textContent = "Místnost s tímto kódem neexistuje.";
    return;
  }
  const playersArr = Object.values(room.players || {});

  // NÁVRAT DO ROZEHRANÉ HRY (při zavření anonymního okna nebo změně prohlížeče)
  if (room.status === "playing") {
    const existingPlayer = playersArr.find(
      (p) => p.name.toLowerCase() === name.toLowerCase()
    );
    if (existingPlayer) {
      enterSession(code, existingPlayer.id);
      return;
    }
    $("landing-error").textContent = "Hra už běží a hráč s touto přezdívkou v ní není.";
    return;
  }

  if (room.status !== "waiting") {
    $("landing-error").textContent = "Hra v této místnosti už skončila.";
    return;
  }
  if (playersArr.length >= room.maxPlayers) {
    $("landing-error").textContent = "Místnost už je plná.";
    return;
  }
  if (playersArr.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
    $("landing-error").textContent = "Tato přezdívka už v místnosti je.";
    return;
  }

  const playerId = generateId();
  await updateRoom(code, (r) => {
    r.players = r.players || {};
    r.players[playerId] = {
      id: playerId,
      name,
      points: 0,
      stationPoints: 0,
      status: "free",
      completedStations: {},
      sentDuelId: null,
      receivedDuelId: null,
      finishedAt: null
    };
    if (Object.keys(r.players).length >= r.maxPlayers) {
      r.status = "playing";
      r.startedAt = Date.now();
    }
    return r;
  });

  enterSession(code, playerId);
};

function enterSession(code, playerId) {
  state.roomCode = code;
  state.playerId = playerId;
  localStorage.setItem("vh_roomCode", code);
  localStorage.setItem("vh_playerId", playerId);
  subscribeRoom(code, onRoomUpdate);
}

$("btn-force-start").onclick = async () => {
  await updateRoom(state.roomCode, (r) => {
    r.status = "playing";
    r.startedAt = Date.now();
    return r;
  });
};

$("btn-leave-wait").onclick = async () => {
  const code = state.roomCode;
  const pid = state.playerId;
  clearSession();
  await updateRoom(code, (r) => {
    if (r.players) delete r.players[pid];
    return r;
  });
};

function clearSession() {
  stopAllTimers();
  if (unsubscribeRoom) {
    unsubscribeRoom();
    unsubscribeRoom = null;
  }
  localStorage.removeItem("vh_roomCode");
  localStorage.removeItem("vh_playerId");
  state.roomCode = null;
  state.playerId = null;
  state.room = null;
  state.activeStationId = null;
  state.acceptDuelId = null;
  state.activeBetDuelId = null;
  state.activeGuessDuelId = null;
  $("modal-incoming-duel").classList.add("hidden");
  $("modal-scanner").classList.add("hidden");
  showScreen("screen-landing");
}

// ==========================================
// 4. HLAVNÍ SMYČKA AKTUALIZACE STAVU HRY
// ==========================================
function onRoomUpdate(room) {
  state.room = room;
  const me = room.players?.[state.playerId];
  if (!me) {
    clearSession();
    return;
  }

  // 1) Čekárna
  if (room.status === "waiting") {
    showScreen("screen-lobby-wait");
    renderWaitingRoom(room, me);
    return;
  }

  // 2) Konec hry
  if (room.status === "finished") {
    stopAllTimers();
    state.activeStationId = null;
    $("modal-incoming-duel").classList.add("hidden");
    $("modal-scanner").classList.add("hidden");
    showScreen("screen-podium");
    renderPodium(room);
    return;
  }

  // 3) Hra běží
  startGameClock(room);

  // Kontrola aktivního duelu (sázky, tipování, výsledek)
  const myActiveDuel = findMyRunningDuel(room, me);
  if (myActiveDuel) {
    if (state.activeStationId) {
      clearInterval(state.stationTimerInterval);
      state.activeStationId = null;
    }
    $("modal-incoming-duel").classList.add("hidden");
    showScreen("screen-duel");
    renderDuelArena(room, me, myActiveDuel);
    return;
  }

  // Pokud hráč právě řeší stanoviště, nerušíme ho
  if (state.activeStationId) {
    return;
  }

  // Pojistka po F5 (obnovení stránky): pokud hráč není na stanovišti ani v duelu, opravíme status na "free"
  if (me.status !== "free") {
    updateRoom(room.code, (r) => {
      if (r.players?.[me.id] && r.players[me.id].status !== "free") {
        r.players[me.id].status = "free";
      }
      return r;
    });
  }

  // Jinak jsme na hlavní obrazovce (Hub)
  if (!$("screen-leaderboard").classList.contains("active")) {
    showScreen("screen-hub");
  }
  renderHub(room, me);

  // Pokud hráč přišel přes QR URL (?station=S1), rovnou otevřeme stanoviště
  if (state.pendingQrStation) {
    const stCode = state.pendingQrStation;
    state.pendingQrStation = null;
    window.history.replaceState({}, "", window.location.pathname);
    openStation(stCode);
    return;
  }

  // Kontrola odložené nebo nové příchozí výzvy k duelu (jen když hráč není na stanovišti)
  checkIncomingChallenge(room, me);
}

function renderWaitingRoom(room, me) {
  $("wait-room-code").textContent = room.code;
  const players = Object.values(room.players || {});
  $("wait-count").textContent = `${players.length} / ${room.maxPlayers}`;

  const isFounder = room.founderId === me.id;
  $("founder-wait-controls").classList.toggle("hidden", !isFounder);

  const list = $("wait-players-list");
  list.innerHTML = "";
  players.forEach((p) => {
    const li = document.createElement("li");
    li.innerHTML = `<span>${p.name} ${p.id === room.founderId ? "👑" : ""}</span>`;
    if (isFounder && p.id !== me.id) {
      const kick = document.createElement("button");
      kick.className = "kick-btn";
      kick.textContent = "×";
      kick.onclick = () =>
        updateRoom(room.code, (r) => {
          delete r.players[p.id];
          return r;
        });
      li.appendChild(kick);
    }
    list.appendChild(li);
  });
}

// ==========================================
// 5. HLAVNÍ OBRAZOVKA (HUB) & DUELOVÉ LOBBY
// ==========================================
function renderHub(room, me) {
  $("hub-player-name").textContent = me.name;
  $("hub-room-code").textContent = room.code;
  $("hub-player-points").textContent = me.points;
  $("founder-hub-controls").classList.toggle("hidden", room.founderId !== me.id);

  // Karty stanovišť S1-S4
  const completed = me.completedStations || {};
  const doneCount = Object.keys(completed).length;
  $("hub-stations-progress").textContent = `${doneCount}/4`;

  const grid = $("stations-grid");
  grid.innerHTML = "";
  Object.values(GAME_DATA.stations).forEach((st) => {
    const isDone = completed[st.id] !== undefined;
    const card = document.createElement("div");
    card.className = `station-card ${isDone ? "done" : ""}`;
    card.innerHTML = `
      <div class="st-title">${st.id}</div>
      <div class="st-sub">${st.title.split("–")[1]?.trim() || ""}</div>
      <div class="st-status">${isDone ? `✅ ${completed[st.id]} b.` : "⬜ Nesplněno"}</div>
    `;
    grid.appendChild(card);
  });

  // Duelové sloty a výběr soupeře
  const sentDuel = me.sentDuelId ? room.duels?.[me.sentDuelId] : null;
  const recvDuel = me.receivedDuelId ? room.duels?.[me.receivedDuelId] : null;
  const sentDone = sentDuel && sentDuel.status === "finished" ? 1 : 0;
  const recvDone = recvDuel && recvDuel.status === "finished" ? 1 : 0;

  $("slot-sent-badge").textContent = `Odeslaná: ${sentDone}/1`;
  $("slot-recv-badge").textContent = `Přijatá: ${recvDone}/1`;

  const banner = $("duel-status-banner");
  const oppList = $("duel-opponents-list");
  banner.classList.add("hidden");
  oppList.innerHTML = "";

  const allPlayers = Object.values(room.players || {});
  const allStationsDone = doneCount === 4;
  const canAffordDuel = me.points >= 2 || (allStationsDone && me.points >= 0);

  // POJISTKA PRO PŘÍCHOZÍ VÝZVU: Nikdo v místnosti už nemůže hráče vyzvat -> zastoupí ho Skřítek
  if (!me.receivedDuelId) {
    const myDefenderId = sentDuel ? sentDuel.defenderId : null;
    const possibleChallengers = allPlayers.filter((p) => {
      if (p.id === me.id) return false;
      if (p.sentDuelId) return false;
      if (p.id === myDefenderId) return false;
      return true;
    });

    if (possibleChallengers.length === 0) {
      const botRecvRow = document.createElement("div");
      botRecvRow.className = "opponent-row";
      if (canAffordDuel) {
        botRecvRow.innerHTML = `
          <div class="opp-info">
            <span class="opp-name">Skřítek (Příchozí výzva)</span>
            <span class="opp-meta">⚔️ Nikdo z hráčů už tě nemůže vyzvat</span>
          </div>
          <button class="btn-challenge">Přijmout</button>
        `;
        botRecvRow.querySelector("button").onclick = () => acceptBotIncomingDuel();
      } else {
        botRecvRow.innerHTML = `
          <div class="opp-info">
            <span class="opp-name">Skřítek (Příchozí výzva)</span>
            <span class="opp-meta">🔒 Pro přijetí duelu získej alespoň 2 b. na stanovišti</span>
          </div>
        `;
      }
      oppList.appendChild(botRecvRow);
    }
  }

  // Pokud má hráč rozeslanou čekající výzvu
  if (sentDuel && sentDuel.status === "pending") {
    const defender = room.players[sentDuel.defenderId];
    banner.classList.remove("hidden");
    banner.innerHTML = `
      <span>⏳ Čekáš na soupeře <strong>${defender?.name || "?"}</strong> (dokončuje stanoviště nebo přijímá výzvu).</span>
      <button id="btn-cancel-pending-duel" class="btn btn-secondary">Zrušit výzvu</button>
    `;
    $("btn-cancel-pending-duel").onclick = () => cancelPendingDuel(sentDuel.id);
    return;
  }

  // Pokud už hráč svou odchozí výzvu vyčerpal
  if (sentDone === 1) {
    banner.classList.remove("hidden");
    banner.textContent = "✅ Svou výzvu k duelu už máš splněnou.";
    return;
  }

  // Kontrola minimálních 2 bodů (s výjimkou All-in při 4/4 stanovištích)
  if (!canAffordDuel) {
    banner.classList.remove("hidden");
    banner.textContent = "🔒 Pro vyvolání duelu potřebuješ alespoň 2 body ze stanovišť.";
    return;
  }

  // Filtrace dostupných soupeřů pro odchozí výzvu
  const myChallengerId = recvDuel ? recvDuel.challengerId : null;
  const validOpponents = allPlayers.filter((p) => {
    if (p.id === me.id) return false;
    if (p.receivedDuelId) return false;
    if (p.id === myChallengerId) return false;
    return true;
  });

  if (validOpponents.length === 0) {
    const row = document.createElement("div");
    row.className = "opponent-row";
    row.innerHTML = `
      <div class="opp-info">
        <span class="opp-name">Skřítek (Odeslaná výzva)</span>
        <span class="opp-meta">🟢 Volný • Všichni ostatní hráči už jsou obsazení</span>
      </div>
      <button class="btn-challenge">Vyzvat</button>
    `;
    row.querySelector("button").onclick = () => sendDuelChallenge("BOT");
    oppList.appendChild(row);
    return;
  }

  validOpponents.forEach((opp) => {
    const isBusy = opp.status === "station";
    const row = document.createElement("div");
    row.className = "opponent-row";
    row.innerHTML = `
      <div class="opp-info">
        <span class="opp-name">${opp.name} (${opp.points} b.)</span>
        <span class="opp-meta">${isBusy ? "⏳ Na stanovišti (výzva se odloží)" : "🟢 Volný"}</span>
      </div>
      <button class="btn-challenge">Vyzvat</button>
    `;
    row.querySelector("button").onclick = () => sendDuelChallenge(opp.id);
    oppList.appendChild(row);
  });
}

// Rozbalování obrázku s pravidly duelů (duel_00) v lobby
const btnToggleDuelRules = $("btn-toggle-duel-rules");
const duelRulesBox = $("duel-rules-box");
if (btnToggleDuelRules && duelRulesBox) {
  renderGameImage(duelRulesBox, GAME_DATA.duelIntroImage || "duel_00");
  btnToggleDuelRules.onclick = () => {
    const isHidden = duelRulesBox.classList.toggle("hidden");
    btnToggleDuelRules.textContent = isHidden ? "📖 Pravidla duelů" : "🔼 Skrýt pravidla duelů";
  };
}

// Živý žebříček
$("btn-open-leaderboard").onclick = () => {
  showScreen("screen-leaderboard");
  renderLeaderboard(state.room, "leaderboard-body");
};
$("btn-close-leaderboard").onclick = () => showScreen("screen-hub");

function renderLeaderboard(room, tbodyId) {
  const tbody = $(tbodyId);
  tbody.innerHTML = "";
  const sorted = Object.values(room.players || {}).sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    return (b.stationPoints || 0) - (a.stationPoints || 0);
  });

  sorted.forEach((p, idx) => {
    const stCount = Object.keys(p.completedStations || {}).length;
    const d1 = p.sentDuelId && room.duels?.[p.sentDuelId]?.status === "finished" ? 1 : 0;
    const d2 = p.receivedDuelId && room.duels?.[p.receivedDuelId]?.status === "finished" ? 1 : 0;
    const tr = document.createElement("tr");
    if (p.id === state.playerId) tr.className = "me";
    tr.innerHTML = `
      <td>${idx + 1}.</td>
      <td>${p.name}</td>
      <td>S: ${stCount}/4 • D: ${d1 + d2}/2</td>
      <td><strong>${p.points} b.</strong></td>
    `;
    tbody.appendChild(tr);
  });
}

// ==========================================
// 6. QR SKENER A PRŮBĚH STANOVIŠTĚ (6A, 6B, 6C)
// ==========================================
function extractStationCode(rawText) {
  const cleaned = rawText.trim();
  try {
    const url = new URL(cleaned);
    const param = url.searchParams.get("station")?.toUpperCase();
    if (param && /^S[1-4]$/.test(param)) return param;
  } catch (e) {
    // Není to URL, hledáme přímo kód stanoviště
  }
  const match = cleaned.toUpperCase().match(/\bS[1-4]\b/);
  return match ? match[0] : null;
}

$("btn-open-scanner").onclick = () => {
  $("modal-scanner").classList.remove("hidden");
  $("manual-station-code").value = "";
  setTimeout(() => $("manual-station-code").focus(), 50);

  if (typeof Html5Qrcode === "undefined" || state.qrScanner) return;
  try {
    const scanner = new Html5Qrcode("qr-reader");
    state.qrScanner = scanner;
    scanner
      .start(
        { facingMode: "environment" },
        { fps: 10, qrbox: 220 },
        (decodedText) => {
          const stCode = extractStationCode(decodedText);
          if (stCode) {
            closeScanner();
            openStation(stCode);
          }
        }
      )
      .catch(() => {
        if (state.qrScanner === scanner) state.qrScanner = null;
      });
  } catch (e) {
    state.qrScanner = null;
  }
};

function closeScanner() {
  $("modal-scanner").classList.add("hidden");
  if (state.qrScanner) {
    const scanner = state.qrScanner;
    state.qrScanner = null;
    try {
      scanner
        .stop()
        .then(() => scanner.clear())
        .catch(() => {});
    } catch (e) {
      // Skener neběžel
    }
  }
}
$("btn-close-scanner").onclick = closeScanner;

function handleManualStationSubmit() {
  const val = $("manual-station-code").value.trim().toUpperCase();
  if (typeof GAME_DATA === "undefined" || !GAME_DATA.stations[val]) {
    alert("Zadej platný kód stanoviště: S1, S2, S3 nebo S4.");
    return;
  }
  closeScanner();
  openStation(val);
}
$("btn-manual-station").onclick = handleManualStationSubmit;
$("manual-station-code").onkeydown = (e) => {
  if (e.key === "Enter") handleManualStationSubmit();
};

async function openStation(stationId) {
  if (state.activeStationId) return;
  const st = GAME_DATA.stations[stationId];
  const me = state.room?.players?.[state.playerId];
  if (!st || !me) return;

  if (me.completedStations?.[stationId] !== undefined) {
    alert("Toto stanoviště už máš splněné!");
    return;
  }

  state.activeStationId = stationId;
  state.questionIndex = 0;
  state.stationResults = [];
  state.stationPenalty = 0;
  state.stationDeductedLive = 0;
  state.hintUsedForCurrentQ = false;
  state.isSubmittingQuestion = false;

  showScreen("screen-station");
  $("station-step-intro").classList.remove("hidden");
  $("station-step-question").classList.add("hidden");
  $("station-step-summary").classList.add("hidden");

  $("station-intro-title").textContent = st.title;
  renderGameImage($("station-intro-img-wrap"), st.introImage);

  try {
    await updateRoom(state.roomCode, (r) => {
      if (r.players?.[state.playerId]) r.players[state.playerId].status = "station";
      return r;
    });
  } catch (e) {
    console.error("Chyba při aktualizaci stavu stanoviště:", e);
  }
}

$("btn-cancel-station-intro").onclick = async () => {
  state.activeStationId = null;
  await updateRoom(state.roomCode, (r) => {
    if (r.players?.[state.playerId]) r.players[state.playerId].status = "free";
    return r;
  });
  showScreen("screen-hub");
};

$("btn-start-station-questions").onclick = () => {
  if (!state.activeStationId) return;
  $("station-step-intro").classList.add("hidden");
  $("station-step-question").classList.remove("hidden");
  loadStationQuestion();
};

function loadStationQuestion() {
  clearInterval(state.stationTimerInterval);
  const st = GAME_DATA.stations[state.activeStationId];
  if (!st) return;

  const q = st.questions[state.questionIndex];
  state.currentSelection = null;
  state.hintUsedForCurrentQ = false;
  state.isSubmittingQuestion = false;

  $("station-q-counter").textContent = `Otázka ${state.questionIndex + 1} / ${st.questions.length}`;
  renderGameImage($("station-q-img-wrap"), q.image);

  // Obsluha nápovědy (−3 body)
  const hintWrap = $("station-hint-wrap");
  const btnShowHint = $("btn-show-hint");
  const hintText = $("station-hint-text");
  if (q.hint) {
    hintWrap.classList.remove("hidden");
    btnShowHint.classList.remove("hidden");
    hintText.classList.add("hidden");
    hintText.textContent = q.hint;

    btnShowHint.onclick = async () => {
      if (state.hintUsedForCurrentQ) return;
      if (!confirm("Opravdu chceš zobrazit nápovědu? Odečtou se ti 3 body.")) return;

      state.hintUsedForCurrentQ = true;
      state.stationPenalty += 3;
      btnShowHint.classList.add("hidden");
      hintText.classList.remove("hidden");

      try {
        await updateRoom(state.roomCode, (r) => {
          const p = r.players?.[state.playerId];
          if (p) {
            const currentPts = p.points || 0;
            const deductNow = Math.min(currentPts, 3);
            p.points = currentPts - deductNow;
            state.stationDeductedLive += deductNow;
          }
          return r;
        });
      } catch (e) {
        console.error("Chyba při odečtu bodů za nápovědu:", e);
      }
    };
  } else {
    hintWrap.classList.add("hidden");
  }

  const controls = $("station-q-controls");
  controls.innerHTML = "";

  if (st.type === "choice") {
    controls.classList.remove("single-col");
    q.options.forEach((opt, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "opt-btn";
      btn.textContent = opt.text;
      btn.onclick = () => {
        controls.querySelectorAll(".opt-btn").forEach((b) => b.classList.remove("selected"));
        btn.classList.add("selected");
        state.currentSelection = idx;
      };
      controls.appendChild(btn);
    });
  } else {
    controls.classList.add("single-col");
    const input = document.createElement("input");
    input.type = "text";
    input.id = "station-text-answer";
    input.placeholder = "Napiš výsledné heslo...";
    input.autocomplete = "off";
    input.oninput = () => {
      state.currentSelection = input.value;
    };
    input.onkeydown = (e) => {
      if (e.key === "Enter") submitCurrentStationQuestion();
    };
    controls.appendChild(input);
    setTimeout(() => input.focus(), 50);
  }

  state.stationSecondsLeft = q.limitSec;
  $("station-q-timer").textContent = formatTime(state.stationSecondsLeft);
  state.stationTimerInterval = setInterval(() => {
    state.stationSecondsLeft--;
    $("station-q-timer").textContent = formatTime(state.stationSecondsLeft);
    if (state.stationSecondsLeft <= 0) {
      submitCurrentStationQuestion();
    }
  }, 1000);
}

$("btn-submit-question").onclick = submitCurrentStationQuestion;

function submitCurrentStationQuestion() {
  if (state.isSubmittingQuestion || !state.activeStationId) return;
  state.isSubmittingQuestion = true;
  clearInterval(state.stationTimerInterval);

  const st = GAME_DATA.stations[state.activeStationId];
  if (!st) return;
  const q = st.questions[state.questionIndex];

  let isCorrect = false;
  if (st.type === "choice") {
    if (state.currentSelection !== null && q.options[state.currentSelection]?.correct) {
      isCorrect = true;
    }
  } else {
    const typed = String(state.currentSelection || "").trim().toLowerCase();
    const expected = String(q.answer).trim().toLowerCase();
    if (typed && typed === expected) {
      isCorrect = true;
    }
  }

  const earned = isCorrect ? st.pointsPerQuestion : 0;
  state.stationResults.push({
    questionId: q.id,
    isCorrect,
    earned
  });

  state.questionIndex++;
  if (state.questionIndex < st.questions.length) {
    loadStationQuestion();
  } else {
    finishStation();
  }
}

async function finishStation() {
  const stId = state.activeStationId;
  const rawEarned = state.stationResults.reduce((sum, item) => sum + item.earned, 0);
  const penalty = state.stationPenalty || 0;
  const netStationPoints = Math.max(0, rawEarned - penalty);
  const remainingPenalty = Math.max(0, penalty - (state.stationDeductedLive || 0));

  $("station-step-question").classList.add("hidden");
  $("station-step-summary").classList.remove("hidden");
  $("station-earned-points").textContent = netStationPoints;

  const ul = $("station-summary-list");
  ul.innerHTML = "";
  state.stationResults.forEach((res, idx) => {
    const li = document.createElement("li");
    li.textContent = `Otázka ${idx + 1}: ${res.isCorrect ? `✅ Správně (+${res.earned} b.)` : "❌ Špatně (0 b.)"}`;
    ul.appendChild(li);
  });

  if (penalty > 0) {
    const penaltyLi = document.createElement("li");
    penaltyLi.textContent = `💡 Použité nápovědy: −${penalty} b.`;
    ul.appendChild(penaltyLi);
  }

  await updateRoom(state.roomCode, (r) => {
    const p = r.players?.[state.playerId];
    if (p) {
      p.status = "free";
      if (p.completedStations?.[stId] === undefined) {
        p.completedStations = p.completedStations || {};
        p.completedStations[stId] = netStationPoints;
        p.points = Math.max(0, (p.points || 0) + rawEarned - remainingPenalty);
        p.stationPoints = (p.stationPoints || 0) + netStationPoints;
      }
    }
    checkAndFinalizeGame(r);
    return r;
  });
}

// OPRAVA: Tlačítko pro návrat ze souhrnu stanoviště zpět do lobby
$("btn-finish-station").onclick = () => {
  state.activeStationId = null;
  if (state.room) {
    onRoomUpdate(state.room);
  } else {
    showScreen("screen-hub");
  }
};

// ==========================================
// 7. DUELY, ODLOŽENÉ VÝZVY A ARÉNA (7A, 7B, 7C)
// ==========================================
async function sendDuelChallenge(defenderId) {
  await updateRoom(state.roomCode, (r) => {
    const me = r.players?.[state.playerId];
    if (!me || me.sentDuelId) return r;

    r.duels = r.duels || {};
    const used = new Set(r.usedDuelQuestions || []);
    let pool = GAME_DATA.duels.filter((d) => !used.has(d.id));
    if (pool.length === 0) pool = GAME_DATA.duels;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    r.usedDuelQuestions = [...used, picked.id];

    const duelId = "d_" + Date.now() + "_" + Math.floor(Math.random() * 1000);

    if (defenderId === "BOT") {
      const botBet = Math.max(2, Math.min(me.points, 5));
      const botGuess = Math.round(picked.answer * (0.85 + Math.random() * 0.3));
      r.duels[duelId] = {
        id: duelId,
        challengerId: me.id,
        defenderId: "BOT",
        status: "betting",
        createdAt: Date.now(),
        questionId: picked.id,
        bets: { BOT: botBet },
        guesses: { BOT: botGuess }
      };
      me.sentDuelId = duelId;
      me.status = "duel";
      return r;
    }

    const defender = r.players?.[defenderId];
    if (!defender || defender.receivedDuelId) return r;

    r.duels[duelId] = {
      id: duelId,
      challengerId: me.id,
      defenderId: defender.id,
      status: "pending",
      createdAt: Date.now(),
      questionId: picked.id
    };
    me.sentDuelId = duelId;
    defender.receivedDuelId = duelId;
    return r;
  });
}

async function acceptBotIncomingDuel() {
  await updateRoom(state.roomCode, (r) => {
    const me = r.players?.[state.playerId];
    if (!me || me.receivedDuelId) return r;

    r.duels = r.duels || {};
    const used = new Set(r.usedDuelQuestions || []);
    let pool = GAME_DATA.duels.filter((d) => !used.has(d.id));
    if (pool.length === 0) pool = GAME_DATA.duels;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    r.usedDuelQuestions = [...used, picked.id];

    const duelId = "d_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
    const botBet = Math.max(2, Math.min(me.points, 5));
    const botGuess = Math.round(picked.answer * (0.85 + Math.random() * 0.3));

    r.duels[duelId] = {
      id: duelId,
      challengerId: "BOT",
      defenderId: me.id,
      status: "betting",
      createdAt: Date.now(),
      questionId: picked.id,
      bets: { BOT: botBet },
      guesses: { BOT: botGuess }
    };
    me.receivedDuelId = duelId;
    me.status = "duel";
    return r;
  });
}

async function cancelPendingDuel(duelId) {
  await updateRoom(state.roomCode, (r) => {
    const duel = r.duels?.[duelId];
    if (!duel || duel.status !== "pending") return r;
    duel.status = "cancelled";
    if (r.players?.[duel.challengerId]) r.players[duel.challengerId].sentDuelId = null;
    if (r.players?.[duel.defenderId]) r.players[duel.defenderId].receivedDuelId = null;
    return r;
  });
}

function checkIncomingChallenge(room, me) {
  const modal = $("modal-incoming-duel");
  if (!me.receivedDuelId) {
    modal.classList.add("hidden");
    clearInterval(state.acceptTimerInterval);
    state.acceptDuelId = null;
    return;
  }

  const duel = room.duels?.[me.receivedDuelId];
  if (!duel || duel.status !== "pending") {
    modal.classList.add("hidden");
    clearInterval(state.acceptTimerInterval);
    state.acceptDuelId = null;
    return;
  }

  const challenger = room.players?.[duel.challengerId];
  $("incoming-challenger-name").textContent = challenger?.name || "Soupeř";
  modal.classList.remove("hidden");

  if (state.acceptDuelId !== duel.id) {
    state.acceptDuelId = duel.id;
    let sec = GAME_DATA.duelAcceptLimitSec;
    $("incoming-accept-timer").textContent = sec;
    clearInterval(state.acceptTimerInterval);
    state.acceptTimerInterval = setInterval(async () => {
      sec--;
      $("incoming-accept-timer").textContent = Math.max(0, sec);
      if (sec <= 0) {
        clearInterval(state.acceptTimerInterval);
        await cancelPendingDuel(duel.id);
      }
    }, 1000);
  }

  $("btn-accept-duel").onclick = async () => {
    clearInterval(state.acceptTimerInterval);
    await updateRoom(room.code, (r) => {
      const d = r.duels?.[duel.id];
      if (!d || d.status !== "pending") return r;
      d.status = "betting";
      if (r.players?.[d.challengerId]) r.players[d.challengerId].status = "duel";
      if (r.players?.[d.defenderId]) r.players[d.defenderId].status = "duel";
      return r;
    });
  };
}

function findMyRunningDuel(room, me) {
  const ids = [me.sentDuelId, me.receivedDuelId].filter(Boolean);
  for (const id of ids) {
    const d = room.duels?.[id];
    if (d && ["betting", "guessing", "finished"].includes(d.status)) {
      if (d.status === "finished" && d.acknowledged?.[me.id]) continue;
      return d;
    }
  }
  return null;
}

function renderDuelArena(room, me, duel) {
  const isChallenger = duel.challengerId === me.id;
  const oppId = isChallenger ? duel.defenderId : duel.challengerId;
  const oppName = oppId === "BOT" ? "Skřítek" : room.players?.[oppId]?.name || "Soupeř";

  $("duel-step-bet").classList.toggle("hidden", duel.status !== "betting");
  $("duel-step-guess").classList.toggle("hidden", duel.status !== "guessing");
  $("duel-step-result").classList.toggle("hidden", duel.status !== "finished");

  // 7A: Tajná sázka
  if (duel.status === "betting") {
    $("duel-opponent-name").textContent = oppName;
    $("duel-my-points").textContent = me.points;

    const myBet = duel.bets?.[me.id];
    const hasBet = myBet !== null && myBet !== undefined;

    $("duel-bet-form").classList.toggle("hidden", hasBet);
    $("duel-bet-waiting").classList.toggle("hidden", !hasBet);

    const allStationsDone = Object.keys(me.completedStations || {}).length === 4;
    const minBet = me.points < 2 && allStationsDone ? me.points : 2;
    const maxBet = Math.max(minBet, me.points);

    const betInput = $("duel-bet-input");
    betInput.min = minBet;
    betInput.max = maxBet;
    $("duel-bet-range").textContent = minBet === maxBet ? `All-in: ${minBet} b.` : `${minBet} až ${maxBet} b.`;

    // Výchozí hodnotu nastavíme jen jednou pro daný duel, aby se nepřepisovala při psaní
    if (state.activeBetDuelId !== duel.id) {
      state.activeBetDuelId = duel.id;
      betInput.value = minBet;
    }

    const submitBet = async () => {
      const val = parseInt(betInput.value, 10);
      if (isNaN(val) || val < minBet || val > maxBet) {
        alert(`Zadej sázku v rozmezí ${minBet} až ${maxBet} bodů.`);
        return;
      }
      await updateRoom(room.code, (r) => {
        const d = r.duels?.[duel.id];
        if (!d || d.status !== "betting") return r;
        d.bets = d.bets || {};
        d.bets[me.id] = val;

        const cBetDone = d.bets[d.challengerId] !== undefined && d.bets[d.challengerId] !== null;
        const dBetDone = d.bets[d.defenderId] !== undefined && d.bets[d.defenderId] !== null;
        if (cBetDone && dBetDone) {
          d.status = "guessing";
          d.guessingStartedAt = Date.now();
        }
        return r;
      });
    };

    $("btn-confirm-bet").onclick = submitBet;
    betInput.onkeydown = (e) => {
      if (e.key === "Enter") submitBet();
    };
  }

  // 7B: Odhadová otázka
  if (duel.status === "guessing") {
    const qObj = GAME_DATA.duels.find((q) => q.id === duel.questionId) || GAME_DATA.duels[0];
    renderGameImage($("duel-q-img-wrap"), qObj.image);

    const myGuess = duel.guesses?.[me.id];
    const hasGuessed = myGuess !== null && myGuess !== undefined;

    $("duel-guess-form").classList.toggle("hidden", hasGuessed);
    $("duel-guess-waiting").classList.toggle("hidden", !hasGuessed);

    if (state.activeGuessDuelId !== duel.id) {
      state.activeGuessDuelId = duel.id;
      $("duel-guess-input").value = "";
      $("duel-guess-timer").textContent = formatTime(GAME_DATA.duelGuessLimitSec);
      clearInterval(state.duelGuessInterval);

      state.duelGuessInterval = setInterval(async () => {
        const currentDuel = state.room?.duels?.[duel.id] || duel;
        if (currentDuel.status !== "guessing") {
          clearInterval(state.duelGuessInterval);
          return;
        }
        const elapsed = (Date.now() - currentDuel.guessingStartedAt) / 1000;
        const left = Math.max(0, Math.ceil(GAME_DATA.duelGuessLimitSec - elapsed));
        $("duel-guess-timer").textContent = formatTime(left);
        if (left <= 0) {
          await finalizeDuel(duel.id);
        }
      }, 500);
    }

    const submitGuess = async () => {
      const raw = $("duel-guess-input").value.trim();
      if (raw === "" || isNaN(Number(raw))) {
        alert("Zadej číselný odhad.");
        return;
      }
      const num = Number(raw);
      await updateRoom(room.code, (r) => {
        const d = r.duels?.[duel.id];
        if (!d || d.status !== "guessing") return r;
        d.guesses = d.guesses || {};
        d.guesses[me.id] = num;

        const cGuessDone = d.guesses[d.challengerId] !== undefined && d.guesses[d.challengerId] !== null;
        const dGuessDone = d.guesses[d.defenderId] !== undefined && d.guesses[d.defenderId] !== null;
        if (cGuessDone && dGuessDone) {
          evaluateDuelMath(r, d);
        }
        return r;
      });
    };

    $("btn-submit-guess").onclick = submitGuess;
    $("duel-guess-input").onkeydown = (e) => {
      if (e.key === "Enter") submitGuess();
    };
  }

  // 7C: Vyhodnocení duelu
  if (duel.status === "finished" && duel.result) {
    clearInterval(state.duelGuessInterval);
    state.activeGuessDuelId = null;
    state.activeBetDuelId = null;

    const res = duel.result;
    $("duel-exact-answer").textContent = res.exactAnswer;

    if (res.isTie) {
      $("duel-result-headline").textContent = "🤝 Remíza! Oba jste stejně blízko.";
    } else if (res.winnerId === me.id) {
      $("duel-result-headline").textContent = `🏆 Vyhrál jsi (+${res.winnerGain} b.)!`;
    } else {
      $("duel-result-headline").textContent = `💸 Prohrál jsi (−${res.loserLoss} b.)`;
    }

    const cName = duel.challengerId === "BOT" ? "Skřítek" : room.players?.[duel.challengerId]?.name || "Vyzývatel";
    const dName = duel.defenderId === "BOT" ? "Skřítek" : room.players?.[duel.defenderId]?.name || "Soupeř";

    $("duel-result-details").innerHTML = `
      <div><strong>${cName}:</strong> tip ${res.challengerGuess !== undefined && res.challengerGuess !== null ? res.challengerGuess : "nestihl"} (sázka ${res.challengerBet} b.)</div>
      <div><strong>${dName}:</strong> tip ${res.defenderGuess !== undefined && res.defenderGuess !== null ? res.defenderGuess : "nestihl"} (sázka ${res.defenderBet} b.)</div>
    `;

    $("btn-finish-duel").onclick = async () => {
      await updateRoom(room.code, (r) => {
        const d = r.duels?.[duel.id];
        if (!d) return r;
        d.acknowledged = d.acknowledged || {};
        d.acknowledged[me.id] = true;
        if (r.players?.[me.id]) r.players[me.id].status = "free";
        checkAndFinalizeGame(r);
        return r;
      });
    };
  }
}

async function finalizeDuel(duelId) {
  await updateRoom(state.roomCode, (r) => {
    const d = r.duels?.[duelId];
    if (d && d.status === "guessing") {
      evaluateDuelMath(r, d);
    }
    return r;
  });
}

function evaluateDuelMath(room, duel) {
  if (duel.status === "finished") return;
  const qObj = GAME_DATA.duels.find((q) => q.id === duel.questionId) || GAME_DATA.duels[0];
  const exact = qObj.answer;

  const cId = duel.challengerId;
  const dId = duel.defenderId;
  const guesses = duel.guesses || {};
  const bets = duel.bets || {};

  const cGuess = guesses[cId];
  const dGuess = guesses[dId];
  const cBet = bets[cId] || 0;
  const dBet = bets[dId] || 0;

  const cDiff = cGuess !== null && cGuess !== undefined ? Math.abs(cGuess - exact) : Infinity;
  const dDiff = dGuess !== null && dGuess !== undefined ? Math.abs(dGuess - exact) : Infinity;

  let winnerId = null;
  let loserId = null;
  let isTie = false;
  let winnerGain = 0;
  let loserLoss = 0;

  if (cDiff === dDiff) {
    isTie = true;
  } else if (cDiff < dDiff) {
    winnerId = cId;
    loserId = dId;
    winnerGain = cBet;
    loserLoss = Math.floor(dBet / 2);
  } else {
    winnerId = dId;
    loserId = cId;
    winnerGain = dBet;
    loserLoss = Math.floor(cBet / 2);
  }

  if (!isTie) {
    if (room.players?.[winnerId]) room.players[winnerId].points += winnerGain;
    if (room.players?.[loserId]) {
      room.players[loserId].points = Math.max(0, room.players[loserId].points - loserLoss);
    }
  }

  duel.status = "finished";
  duel.result = {
    exactAnswer: exact,
    challengerGuess: cGuess !== undefined ? cGuess : null,
    defenderGuess: dGuess !== undefined ? dGuess : null,
    challengerBet: cBet,
    defenderBet: dBet,
    winnerId,
    loserId,
    isTie,
    winnerGain,
    loserLoss
  };
}

// ==========================================
// 8. CELKOVÝ ČASOVAČ A UKONČENÍ HRY
// ==========================================
function startGameClock(room) {
  if (state.gameTimerInterval) return;
  if (!room.durationMin || room.durationMin <= 0) {
    $("hub-game-timer").textContent = "Bez limitu";
    return;
  }

  const updateTick = async () => {
    const r = state.room;
    if (!r || r.status !== "playing") return;
    const totalSec = r.durationMin * 60;
    const elapsed = (Date.now() - r.startedAt) / 1000;
    const left = Math.max(0, Math.ceil(totalSec - elapsed));
    $("hub-game-timer").textContent = `Zbývá ${formatTime(left)}`;
    if (left <= 0) {
      clearInterval(state.gameTimerInterval);
      state.gameTimerInterval = null;
      await updateRoom(r.code, (curr) => {
        curr.status = "finished";
        return curr;
      });
    }
  };

  updateTick();
  state.gameTimerInterval = setInterval(updateTick, 1000);
}

function checkAndFinalizeGame(room) {
  const players = Object.values(room.players || {});
  if (players.length === 0) return;
  const everyoneDone = players.every((p) => {
    const all4Stations = Object.keys(p.completedStations || {}).length === 4;
    const sentFinished = p.sentDuelId && room.duels?.[p.sentDuelId]?.status === "finished";
    const recvFinished = p.receivedDuelId && room.duels?.[p.receivedDuelId]?.status === "finished";
    return all4Stations && sentFinished && recvFinished;
  });
  if (everyoneDone) {
    room.status = "finished";
  }
}

$("btn-founder-end-game").onclick = async () => {
  if (!confirm("Opravdu chceš hru ukončit pro všechny hráče a vyhlásit výsledky?")) return;
  await updateRoom(state.roomCode, (r) => {
    r.status = "finished";
    return r;
  });
};

function renderPodium(room) {
  const sorted = Object.values(room.players || {}).sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    return (b.stationPoints || 0) - (a.stationPoints || 0);
  });

  const medals = ["🥇 1. místo", "🥈 2. místo", "🥉 3. místo"];
  const top3 = $("podium-top3");
  top3.innerHTML = "";
  for (let i = 0; i < 3; i++) {
    const p = sorted[i];
    const box = document.createElement("div");
    box.className = `podium-box ${i === 0 ? "first" : ""}`;
    box.innerHTML = p
      ? `<div>${medals[i]}</div><strong>${p.name}</strong><div>${p.points} b.</div>`
      : `<div>${medals[i]}</div><div class="muted">—</div>`;
    top3.appendChild(box);
  }

  renderLeaderboard(room, "final-leaderboard-body");
}

$("btn-exit-finished-room").onclick = clearSession;

function stopAllTimers() {
  clearInterval(state.stationTimerInterval);
  clearInterval(state.gameTimerInterval);
  clearInterval(state.acceptTimerInterval);
  clearInterval(state.duelGuessInterval);
  state.stationTimerInterval = null;
  state.gameTimerInterval = null;
  state.acceptTimerInterval = null;
  state.duelGuessInterval = null;
}

// ==========================================
// 9. SPUŠTĚNÍ APLIKACE
// ==========================================
(async function boot() {
  await initBackend();
  if (state.roomCode && state.playerId) {
    subscribeRoom(state.roomCode, onRoomUpdate);
  } else {
    showScreen("screen-landing");
  }
})();
