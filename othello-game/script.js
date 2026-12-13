/**
 * Othello +「まじかるモード」総合コントローラー
 * 通常のオセロ処理に加え、13種類の固有魔法の挙動、CPUの思考・魔法発動ロジック、
 * およびDOM（HTML要素）の更新と各種エフェクトのアニメーション制御を行います。
 */

// ==========================================
// 1. 基本定数の定義
// ==========================================
const EMPTY = 0; // マスに石がない状態
const BLACK = 1; // 黒石
const WHITE = 2; // 白石
const ROWS = 8;  // 盤面の行数 (8x8のオセロ盤)
const COLS = 8;  // 盤面の列数 (8x8のオセロ盤)

// 石をひっくり返すための8方向の探索用座標差分 (縦移動量, 横移動量)
const DIRECTIONS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];

// ゲームに登場する全13種類の魔法リスト
// id: 内部判定用の固有番号
// name: 魔法名
// desc: ツールチップなどで表示される魔法の効果説明
// requiresTarget: falseの場合は押下直後に効果発動。文字列（'stone'等）の場合は、プレイヤーが盤面をクリックして対象を選ぶモードに移行します。
const ALL_MAGICS = [
  { id: 1, name: "桜羽エマ（魔女殺し）", desc: "相手の魔法をカードごと物理的に1枚打ち消す（実質的に手札を4枚にする）。", requiresTarget: false },
  { id: 2, name: "二階堂ヒロ（死に戻り）", desc: "自分と相手の魔法をそれぞれの状態で引き直す。", requiresTarget: false },
  { id: 3, name: "夏目アンアン（洗脳）", desc: "次の相手のターンに石を置くマスを指定し、そこにしか置けなくする（※相手に置けるマスがない場合は使用不可）。", requiresTarget: 'valid_opponent' },
  { id: 4, name: "城ケ崎ノア（液体操作）", desc: "盤面上の任意の石1つを、指定した色（黒/白）に直接書き換える。", requiresTarget: 'stone' },
  { id: 5, name: "蓮見レイア（視線誘導）", desc: "相手の手札の魔法1つをランダムで使用済み（使用不可）にする。", requiresTarget: false },
  { id: 6, name: "佐伯ミリア（入れ替わり）", desc: "盤面上の自分の石1つと、相手の石1つの場所を入れ替える。", requiresTarget: 'miria_1' },
  { id: 7, name: "宝生マーゴ（モノマネ）", desc: "相手の未使用魔法を1つコピーして自分のカードとして上書きする（※コピーしたとき、ターンは消費されない）。", requiresTarget: false },
  { id: 8, name: "黒部ナノカ（幻視）", desc: "相手は3ターンの間、魔法を使用できなくなる。", requiresTarget: false },
  { id: 9, name: "紫藤アリサ（発火）", desc: "選択した石を発火させる。3ターン後にそこにある石は消滅する。", requiresTarget: 'cell' },
  { id: 10, name: "橘シェリー（怪力）", desc: "現在配置されているすべての石の数を維持したままランダムなマスに置き直す。", requiresTarget: false },
  { id: 11, name: "遠野ハンナ（浮遊）", desc: "盤面上の任意の石1つを、別の空いているマスへ移動させる。", requiresTarget: 'hanna_1' },
  { id: 12, name: "沢渡ココ（千里眼）", desc: "相手の伏せられている手札の魔法をすべて公開する。", requiresTarget: false },
  { id: 13, name: "氷上メルル（治療）", desc: "盤面を1ターン前（相手が打つ前）の状態まで時を戻す。さらに、相手が直前に打っていたマスを封鎖する。", requiresTarget: false },
  { id: 14, name: "月代ユキ（■■）", desc: "13種類の魔法の中から好きなものを1つ選んで使用する。", requiresTarget: false }
];

function isCopiedSpell(spell) {
  return !!(spell && spell.name && (spell.name.startsWith('宝生マーゴ→') || spell.name.startsWith('月代ユキ→')));
}

function stripCopyPrefix(name) {
  return String(name || '').replace(/^(?:宝生マーゴ→|月代ユキ→)+/, '');
}

function getMagicTrueId(spell) {
  if (!spell) return 0;
  if (spell.name && spell.name.startsWith('宝生マーゴ→')) return 7;
  if (spell.name && spell.name.startsWith('月代ユキ→')) return 14;
  return spell.id;
}

// ==========================================
// Egaroucid AI (WASM) 遅延ロード処理
// ==========================================
let ai_loaded = false;
let ai_initializing = false;
let initializing_var = null;

function initialize_ai() {
  if (window.Module && window.Module['onRuntimeInitialized']) {
    try {
      let percent_pointer = window.Module._malloc(4);
      let init_result = window.Module._init_ai(percent_pointer);
      window.Module._free(percent_pointer);
      if (init_result === 0) {
        console.log("Egaroucid AI Loaded Successfully.");
        ai_initializing = false;
      } else {
        console.error("Egaroucid AI Load Failed. (init_result != 0)");
        ai_initializing = false;
      }
    } catch (exception) {
      console.error("Egaroucid AI Exception:", exception);
      ai_initializing = false;
    }
    if (initializing_var) clearInterval(initializing_var);
  }
}

// 二階堂ヒロ(裏)が選択された時だけ裏で非同期ロード
function loadEgaroucidAI() {
  if (ai_loaded) return;
  ai_loaded = true;
  ai_initializing = true;
  console.log("Loading Egaroucid AI in background (Nikaido Hiro Ura selected)...");

  window.Module = {
    'noInitialRun': true,
    'onRuntimeInitialized': function () {
      if (initializing_var) clearInterval(initializing_var);
      initializing_var = setInterval(initialize_ai, 100);
    }
  };

  const scriptElem = document.createElement('script');
  scriptElem.src = 'https://www.egaroucid.nyanyan.dev/ja/web/ai.js';
  scriptElem.onerror = () => {
    console.error("Failed to load ai.js");
    ai_initializing = false;
  };
  document.body.appendChild(scriptElem);
}

// ==========================================
// 2. 状態管理変数 (ステート)
// ==========================================
// --- 定石（オープニングブック） ---
const OPENING_BOOK = [
  "f5d6c3d3c4f4f6f3e6e7d7c5b6b4a5a3b3c6a4b5a2c2d2e3a6e8e2c7g3f7d1f2e1h3g2h1h2g1g4c1f1h4g6g7f8g8h8h5g5a7c8a1d8b2b1h6h7b8b7a8", // 虎コンボス定石
  "f5d6c3d3c4f4c5b3c2e6c6b4b5d2e3a6c1f3e2g4f6e1d1b1g5f1h3g6h6c7g3f2b6a5c8g7a4a3e7e8d8h4h5d7h8b8b7f8f7h7g2g1h1h2a1g8a8a7a2b2", // 虎大量定石
  "f5d6c3d3c4f4f6g5e6d7e3c5f3e7h5e2c6d2c2g3d1h4h3g4e1f2c7c1b1g2h1h2g6f7c8d8h6g7g8f8h8h7e8b5a4b6a5b4a3b3a2b7b8a8a7a6g1f1b2a1", // 虎ノーカン定石
  "f5f6e6d6c5e3d3f4f3e2g4g5f2h3f1c2c3c6c7c4d7b5b6d8b4a3a4b3d2c1e8f8e7g3f7d1e1g1h6h5g6g8h4c8g7h8h7g2h1h2b1a7a6a5b2b7a8b8a2a1", // 牛定石
  "f5f6e6d6f7e3d7e7d8c8b8f8c4c5c7g5c6g8d3g6f3c3f4g4b3e2f1d1h5h4h3g3h2c2c1a3b2b4f2d2a2b6a4b1a5a7b5a6a8b7h6g7e1a1h8h7e8g1g2h1", // 蛇定石
  "f5d6c5f4e3c6d3f6e6d7g4c4g5c3f7d2e7f2e2f3c1g3f1h4h5h3h2e8b4c2b3f8b5d1e1b6c7d8a6g6b8b2a1g2h1g1b1a4a5c8g8g7h8a7b7a3a2a8h7h6"  // 兎ローズ定石
];

// 180度回転した定石（戦法が全く同じになるもの）を動的に生成して追加
const rotatedBooks = OPENING_BOOK.map(book => {
  let rotated = "";
  for (let i = 0; i < book.length; i += 2) {
    const cCode = book.charCodeAt(i) - 97; // 0-based 列 (a=0)
    const rNum = parseInt(book[i + 1], 10); // 1-based 行 (1=1)
    // 180度回転は、列を 7-col に、行を 9-row に反転させる
    rotated += String.fromCharCode(97 + (7 - cCode)) + (9 - rNum).toString();
  }
  return rotated;
});
OPENING_BOOK.push(...rotatedBooks);

let currentMoveHistory = "";  // 現在の着手履歴（例: "f5d6"）

// --- 基本のオセロゲーム用 ---
let board = [];               // 盤面の状態（2次元配列）。EMPTY, BLACK, WHITEのいずれかが入る。
let currentTurn = BLACK;      // 現在誰のターンか（先手は必ず黒）
let playerScores = { [BLACK]: 2, [WHITE]: 2 }; // 黒と白のそれぞれの石の数
let isCPUThinking = false;    // CPUが思考中（プレイヤーの操作を無効にするフラグ）

let playerLastActionableMagic = null; // マーゴが真似るために、プレイヤーが最後に発動した特定の対象魔法（4, 6, 11）を記録
let gameEnded = false;        // ゲームが終了したかどうかのフラグ
let validMoves = [];          // 現在のターンプレイヤーが石を置ける座標と、ひっくり返せる石の一覧
let isManosabaMode = false;   // 「まじかるモード（魔法あり）」が選ばれているかどうか
let isSpecialMode = false;    // 「特殊モード」が選ばれているかどうか
let specialOpponent = null;   // 特殊モードの相手
let opponentType = 'cpu';     // 'cpu' または 'pvp'
let cpuDifficulty = 2;        // CPUの強さ (1:弱い 2:普通 3:強い 7:定石)

function getCpuName() {
  if (isSpecialMode) {
    const names = {
      "anan_noa": "ノア&アンアン",
      "miria": "佐伯ミリア",
      "arisa": "紫藤アリサ",
      "sherry_hanna": "シェリー&ハンナ",
      "margo": "宝生マーゴ"
    };
    return names[specialOpponent] || "CPU";
  }
  if (isManosabaMode) {
    const names = { 4: "氷上メルル", 5: "黒部ナノカ", 7: "桜羽エマ" };
    return names[cpuDifficulty] || "CPU";
  } else {
    const names = { 1: "沢渡ココ", 3: "蓮見レイア", 7: "二階堂ヒロ", /* 15: "ゴクチョー", */ 16: "二階堂ヒロ(裏)" };
    return names[cpuDifficulty] || "CPU";
  }
}
let playerColor = BLACK;      // プレイヤーの色
let cpuColor = WHITE;         // CPUの色

// --- まじかる（魔法）モード用 ---
let magicHistory = [];          // 直近の盤面状態を保存しておく履歴（氷上メルルの巻き戻し魔法で使用）
let fireStates = [];            // 紫藤アリサの魔法で発火しているマスのリスト({r, c, turns:残りターン数})
let playerMagics = [];          // プレイヤーに手札として配られている5つの魔法オブジェクト配列
let cpuMagics = [];             // CPUに手札として配られている5つの魔法オブジェクト配列
let cpuSpecialDeck = [];        // 特殊モード用のCPUの控えデッキ（10枚や20枚から手札を引いた後の残り）

// 魔法使用回数の変数は撤去（無制限化に伴い削除）

// 「完全ゲーム中1回のみ」の制限を管理するためのグローバル使用済みIDリスト
let playerUsedMagicIds = new Set();
let cpuUsedMagicIds = new Set();

let targetingState = null;      // 対象選択中かどうか。null以外なら選択中のモード('stone', 'cell'など)
let targetingCache = null;      // ハンナやミリアなど「石を選んでから別のアクションをする」ための、最初のクリック位置の一時保存用
let activeMagicIndex = null;    // 現在使用しようとしている（ダイアログなどを出している）魔法の手札インデックス
let activeMagicIsCpuDeck = false; // P2(CPU側)の手札から選ばれた魔法かどうかを判定
let activeYukiChosenSpell = null; // 月代ユキから発動するために選択された既存魔法オブジェクト

// 魔法の特殊効果によるステータス異常フラグ
let forcedOpponentMove = null;  // アンアンの魔法により、相手がここにしか置けなくなった座標
let cpuMagicBlocked = 0;    // ナノカの魔法により、CPUが次のターン魔法を使えない残りターン数
let playerMagicBlocked = 0; // ナノカの魔法により、プレイヤーが次のターン魔法を使えない残りターン数
let cpuMagicRevealed = false;   // ココの魔法により、CPUの伏せられた手札魔法が丸見えになるフラグ

// 特殊な演出を施すためのトラッキング変数
let lastPlacedMove = null;      // 前回置かれた（あるいは魔法を使った）アクションの記録
let bannedOpponentMove = null;  // メルルで巻き戻された際、相手が直前に打っていたため打つことが禁じられた手
let specialStones = [];         // ノア(変色)、ハンナ(移動)、ミリア(入れ替え)などで特殊なグロー効果を与える石を記録する2次元配列

// オンライン対戦用：通知モーダル表示中・自動パス待機中・アニメ再生中に受信した相手アクションを順序通り処理するためのキュー
let remoteActionQueue = [];
let isRemoteMagicModalOpen = false;
let isDrainingRemoteActions = false;
let autoPassTimerId = null;
let activeCpuMagicCloseHandler = null;

function isOnlineActionBlocked() {
  return isCPUThinking || isRemoteMagicModalOpen;
}

function resetOnlineAsyncState() {
  if (autoPassTimerId) {
    clearTimeout(autoPassTimerId);
    autoPassTimerId = null;
  }
  remoteActionQueue = [];
  isRemoteMagicModalOpen = false;
  isDrainingRemoteActions = false;
  const cpuModal = document.getElementById('cpu-magic-modal');
  const btnClose = document.getElementById('btn-close-cpu-magic');
  if (cpuModal) cpuModal.style.display = 'none';
  if (btnClose && activeCpuMagicCloseHandler) {
    btnClose.removeEventListener('click', activeCpuMagicCloseHandler);
    activeCpuMagicCloseHandler = null;
  }
}

function drainRemoteActionQueue() {
  if (isDrainingRemoteActions || gameEnded) return;
  isDrainingRemoteActions = true;
  try {
    while (!gameEnded && !isOnlineActionBlocked() && remoteActionQueue.length > 0) {
      const item = remoteActionQueue.shift();
      if (item.kind === 'place') {
        applyRemoteMove(item.r, item.c, item.timeLeft);
      } else if (item.kind === 'magic') {
        applyRemoteMagic(item.data);
      } else if (item.kind === 'magic_margo_copy') {
        applyRemoteMargoCopy(item.data);
      }
    }
  } finally {
    isDrainingRemoteActions = false;
  }
}

// ==========================================
// 3. HTML(DOM) 要素の取得
// ==========================================
// スクリプト内で操作するHTML要素を取得し、変数に格納しておきます。
const boardEl = document.getElementById('board');
const playerScoreEl = document.getElementById('player-score');
const cpuScoreEl = document.getElementById('cpu-score');
const playerScoreCard = document.getElementById('player-score-card');
const cpuScoreCard = document.getElementById('cpu-score-card');
const playerLabelEl = document.getElementById('player-label');
const cpuLabelEl = document.getElementById('cpu-label');
const turnIndicator = document.getElementById('turn-indicator');
const titleScreenModal = document.getElementById('title-screen');
const gameOverModal = document.getElementById('game-over-modal');
const passModal = document.getElementById('pass-modal');
const winnerText = document.getElementById('winner-text');
const surrenderBtn = document.getElementById('surrender-btn');
const undoBtn = document.getElementById('undo-btn');
const galleryBtn = document.getElementById('gallery-btn');
let undoSnapshot = null;         // 1手戻る用スナップショット（直前のプレイヤー着手前状態）
let pendingUndoSnapshot = null;  // プレイヤー着手直後の保留スナップショット
const btnPlayBlack = document.getElementById('btn-play-black');
const btnPlayWhite = document.getElementById('btn-play-white');
const radios = document.getElementsByName('game-mode');
const pMagicDeck = document.getElementById('player-magic-deck');
const cMagicDeck = document.getElementById('cpu-magic-deck');
const magicConfirmModal = document.getElementById('magic-confirm-modal');
const magicConfirmName = document.getElementById('magic-confirm-name');
const magicConfirmImg = document.getElementById('magic-confirm-img');
const magicConfirmDesc = document.getElementById('magic-confirm-desc');
const btnCancelMagic = document.getElementById('btn-cancel-magic');
const btnConfirmMagic = document.getElementById('btn-confirm-magic');
const magicViewModal = document.getElementById('magic-view-modal');
const magicViewName = document.getElementById('magic-view-name');
const magicViewImg = document.getElementById('magic-view-img');
const magicViewDesc = document.getElementById('magic-view-desc');
const btnCloseMagicView = document.getElementById('btn-close-magic-view');
const targetBar = document.getElementById('targeting-bar');
const targetInfo = document.getElementById('targeting-info');
const colorSelectModal = document.getElementById('color-select-modal');
const confirmSurrenderModal = document.getElementById('confirm-surrender-modal');
const restartBtn = document.getElementById('restart-btn');
const finalPlayerScore = document.getElementById('final-player-score');
const finalCpuScore = document.getElementById('final-cpu-score');
const volumeSlider = document.getElementById('volume-slider');
const volumeIcon = document.getElementById('volume-icon');
const bgmVolumeSlider = document.getElementById('bgm-volume-slider');
const bgmVolumeIcon = document.getElementById('bgm-volume-icon');
const genericAlertModal = document.getElementById('generic-alert-modal');
const genericAlertMessage = document.getElementById('generic-alert-message');
const btnCloseGenericAlert = document.getElementById('btn-close-generic-alert');
const playerTimerEl = document.getElementById('player-timer');
const cpuTimerEl = document.getElementById('cpu-timer');

// オンライン対戦用 持ち時間管理 (各10分 = 600秒)
const DEFAULT_TIME_LIMIT = 600;
let playerTimeLeft = DEFAULT_TIME_LIMIT;
let cpuTimeLeft = DEFAULT_TIME_LIMIT;
let onlineGameTimer = null;

function formatOnlineTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function updateTimerDisplay() {
  if (!playerTimerEl || !cpuTimerEl) return;
  if (!window.isOnlineMode) {
    playerTimerEl.style.display = 'none';
    cpuTimerEl.style.display = 'none';
    return;
  }

  playerTimerEl.style.display = 'block';
  cpuTimerEl.style.display = 'block';

  playerTimerEl.textContent = formatOnlineTime(playerTimeLeft);
  cpuTimerEl.textContent = formatOnlineTime(cpuTimeLeft);

  if (currentTurn === playerColor) {
    playerTimerEl.classList.add('active-timer');
    cpuTimerEl.classList.remove('active-timer');
  } else {
    cpuTimerEl.classList.add('active-timer');
    playerTimerEl.classList.remove('active-timer');
  }

  if (playerTimeLeft <= 60) playerTimerEl.classList.add('danger-timer');
  else playerTimerEl.classList.remove('danger-timer');

  if (cpuTimeLeft <= 60) cpuTimerEl.classList.add('danger-timer');
  else cpuTimerEl.classList.remove('danger-timer');
}

function startOnlineTimer() {
  if (onlineGameTimer) clearInterval(onlineGameTimer);
  updateTimerDisplay();

  onlineGameTimer = setInterval(() => {
    if (gameEnded) {
      clearInterval(onlineGameTimer);
      onlineGameTimer = null;
      return;
    }

    if (currentTurn === playerColor) {
      playerTimeLeft--;
      if (playerTimeLeft <= 0) {
        playerTimeLeft = 0;
        updateTimerDisplay();
        clearInterval(onlineGameTimer);
        onlineGameTimer = null;
        handleTimeOut(true);
        return;
      }
    } else {
      cpuTimeLeft--;
      if (cpuTimeLeft <= 0) {
        cpuTimeLeft = 0;
        updateTimerDisplay();
        clearInterval(onlineGameTimer);
        onlineGameTimer = null;
        handleTimeOut(false);
        return;
      }
    }
    updateTimerDisplay();
  }, 1000);
}

function handleTimeOut(isMe) {
  if (gameEnded) return;
  gameEnded = true;
  isCPUThinking = false;
  resetOnlineAsyncState();
  surrenderBtn.style.display = 'none';
  if (onlineGameTimer) {
    clearInterval(onlineGameTimer);
    onlineGameTimer = null;
  }

  finalPlayerScore.textContent = playerScores[playerColor];
  finalCpuScore.textContent = playerScores[cpuColor];
  const fpLabel = document.getElementById('final-player-label');
  const fcLabel = document.getElementById('final-cpu-label');
  if (fpLabel && fcLabel) {
    fpLabel.textContent = window.formatDisplayName ? window.formatDisplayName(window.localPlayerName) : "あなた";
    fcLabel.textContent = window.formatDisplayName ? window.formatDisplayName(window.remotePlayerName) : "相手";
  }

  if (isMe) {
    if (window.isOnlineMode && window.netSendAction) {
      window.netSendAction({ type: 'timeout' });
    }
    const opName = window.formatDisplayName ? window.formatDisplayName(window.remotePlayerName) : "相手";
    winnerText.textContent = `時間切れ (${opName}の勝ち)`;
    winnerText.className = "lose";
  } else {
    winnerText.textContent = "相手の時間切れ (あなたの勝ち！)";
    winnerText.className = "win";
  }

  const copyBtn = document.getElementById('btn-copy-record');
  if (copyBtn) {
    const isNormal = (!isManosabaMode && !isSpecialMode);
    if (isNormal && window.isOnlineMode) {
      copyBtn.style.display = 'block';
    } else {
      copyBtn.style.display = 'none';
    }
  }
  gameOverModal.style.display = 'flex';
  if (window.isOnlineMode && window.netFinishGame) {
    window.netFinishGame();
  }
}

window.handleRemoteTimeout = function() {
  handleTimeOut(false);
};

/**
 * 汎用アラートモーダルを表示します。
 * @param {string} message - 表示するメッセージ
 * @param {function} [callback] - モーダルを閉じた後に実行するコールバック
 */
function showModalAlert(message, callback) {
  if (genericAlertModal && genericAlertMessage && btnCloseGenericAlert) {
    genericAlertMessage.innerHTML = message;
    genericAlertModal.style.display = 'flex';
    const closeHandler = () => {
      genericAlertModal.style.display = 'none';
      btnCloseGenericAlert.removeEventListener('click', closeHandler);
      genericAlertModal.removeEventListener('click', overlayHandler);
      document.removeEventListener('keydown', keyHandler);
      if (callback) callback();
    };
    const overlayHandler = (e) => {
      if (e.target === genericAlertModal) closeHandler();
    };
    const keyHandler = (e) => {
      if (e.key === 'Escape' || e.key === 'Enter') closeHandler();
    };
    btnCloseGenericAlert.addEventListener('click', closeHandler);
    genericAlertModal.addEventListener('click', overlayHandler);
    document.addEventListener('keydown', keyHandler);
  } else {
    alert(message);
    if (callback) callback();
  }
}

// 効果音・BGMファイルの事前読み込み
const bgmSound = new Audio('BGM/はてなパズル.mp3');
bgmSound.loop = true;
bgmSound.volume = 0.05;
const placeSound = new Audio('SE/ishi.mp3');
const spraySound = new Audio('SE/spray.mp3');
const fireSound = new Audio('SE/fire.mp3');
const panchiSound = new Audio('SE/panchi.mp3');
const magicSound = new Audio('SE/magic.mp3');
const shuffleSound = new Audio('SE/shuffle.mp3');
const allSounds = [placeSound, spraySound, fireSound, panchiSound, magicSound, shuffleSound];
placeSound.volume = 0.5;
spraySound.volume = 0.3;
fireSound.volume = 0.3;
panchiSound.volume = 0.3;
magicSound.volume = 0.3;

//allSounds.forEach(s => s.volume = 0.5);

function playMagicSound(spellId) {
  if (spellId === 2) return; // 二階堂ヒロはshuffle.mp3のみ鳴らす
  let s = magicSound;
  if (spellId === 4) s = spraySound;       // 城ケ崎ノア
  else if (spellId === 9) s = fireSound;   // 紫藤アリサ
  else if (spellId === 10) s = panchiSound;// 橘シェリー

  s.currentTime = 0;
  s.play().catch(e => console.warn('魔法の音源再生がブロックされました:', e));
}

// ==========================================
// 4. ゲームの初期化 (Initialization)
// ==========================================
/**
 * タイトル画面で色を選んだ時に呼ばれ、ゲームを初期状態にリセットして開始します。
 * @param {number} selectedPlayerColor - プレイヤーが選んだ色 (BLACK 又は WHITE)
 */
function initGame(selectedPlayerColor) {
  // タイトルを非表示にして縦スペースを節約
  const gameHeader = document.getElementById('game-header');
  if (gameHeader) gameHeader.style.display = 'none';

  // 色の決定とモードの判定
  playerColor = selectedPlayerColor;
  cpuColor = playerColor === BLACK ? WHITE : BLACK;
  playerLastActionableMagic = null;
  const modeRadios = document.getElementsByName('game-mode');
  if (modeRadios.length) {
    for (const radio of modeRadios) {
      if (radio.checked) {
        if (radio.value === 'manosaba') {
          isManosabaMode = true; isSpecialMode = false;
        } else if (radio.value === 'special') {
          isManosabaMode = true; isSpecialMode = true;
        } else {
          isManosabaMode = false; isSpecialMode = false;
        }
      }
    }
  }

  const opRadios = document.getElementsByName('opponent-type');
  if (opRadios.length) { for (const radio of opRadios) { if (radio.checked) opponentType = radio.value; } }
  if (window.isOnlineMode) { opponentType = 'pvp'; }

  if (isSpecialMode) {
    const specialRadios = document.getElementsByName('special-opponent');
    for (const radio of specialRadios) { if (radio.checked) specialOpponent = radio.value; }
    if (specialOpponent === 'ema') { cpuDifficulty = 1; } else if (specialOpponent === 'leia') { cpuDifficulty = 3; } else { cpuDifficulty = 4; } // 特殊モードは強制的にLv4
  } else if (isManosabaMode) {
    const diffRadios = document.getElementsByName('cpu-difficulty-manosaba');
    if (diffRadios.length) { for (const radio of diffRadios) { if (radio.checked) cpuDifficulty = parseInt(radio.value, 10); } }
  } else {
    const diffRadios = document.getElementsByName('cpu-difficulty-normal');
    if (diffRadios.length) { for (const radio of diffRadios) { if (radio.checked) cpuDifficulty = parseInt(radio.value, 10); } }
  }
  if (cpuDifficulty === 15 || cpuDifficulty === 16) {
    loadEgaroucidAI();
  }

  // 盤面をすべて空(EMPTY)の配列で初期化し、中央の4マスに初期の石を配置
  board = Array(ROWS).fill().map(() => Array(COLS).fill(EMPTY));
  board[3][3] = WHITE; board[3][4] = BLACK; board[4][3] = BLACK; board[4][4] = WHITE;

  currentTurn = BLACK; // オセロは常に黒が先手
  isCPUThinking = false;
  gameEnded = false;
  resetOnlineAsyncState();
  currentMoveHistory = ""; // 着手履歴のリセット

  // 各種変数のリセット
  magicHistory = []; fireStates = []; playerMagics = []; cpuMagics = []; cpuSpecialDeck = [];
  playerUsedMagicIds.clear(); cpuUsedMagicIds.clear();
  targetingState = null; targetingCache = null; activeMagicIndex = null; activeMagicIsCpuDeck = false; activeYukiChosenSpell = null;
  forcedOpponentMove = null; cpuMagicBlocked = 0; playerMagicBlocked = 0; cpuMagicRevealed = false;
  lastPlacedMove = null; bannedOpponentMove = null;
  undoSnapshot = null; pendingUndoSnapshot = null;
  // 特殊装飾用の配列もリセット
  specialStones = Array(ROWS).fill().map(() => Array(COLS).fill(null));

  // UIの非表示設定などのリセット
  titleScreenModal.style.display = 'none'; gameOverModal.style.display = 'none';
  passModal.style.display = 'none'; confirmSurrenderModal.style.display = 'none'; surrenderBtn.style.display = 'block';
  updateUndoButtonUI();
  updateGalleryButtonUI();

  // スコアボード上のUIテキストを正しい色に設定
  if (window.isOnlineMode) {
    const myName = window.formatDisplayName ? window.formatDisplayName(window.localPlayerName) : window.localPlayerName;
    const opName = window.formatDisplayName ? window.formatDisplayName(window.remotePlayerName) : window.remotePlayerName;
    playerLabelEl.textContent = `${myName} (${playerColor === BLACK ? '黒' : '白'})`;
    cpuLabelEl.textContent = `${opName} (${cpuColor === BLACK ? '黒' : '白'})`;
  } else {
    playerLabelEl.textContent = opponentType === 'pvp' ? `プレイヤー1 (${playerColor === BLACK ? '黒' : '白'})` : `あなた (${playerColor === BLACK ? '黒' : '白'})`;
    cpuLabelEl.textContent = opponentType === 'pvp' ? `プレイヤー2 (${cpuColor === BLACK ? '黒' : '白'})` : `${getCpuName()} (${cpuColor === BLACK ? '黒' : '白'})`;
  }
  document.querySelector('#player-score-card .score-avatar').className = `score-avatar ${playerColor === BLACK ? 'black-disc' : 'white-disc'}`;
  document.querySelector('#cpu-score-card .score-avatar').className = `score-avatar ${cpuColor === BLACK ? 'black-disc' : 'white-disc'}`;

  // オンライン対戦時の持ち時間タイマー初期化 (10分 = 600秒)
  if (onlineGameTimer) {
    clearInterval(onlineGameTimer);
    onlineGameTimer = null;
  }
  playerTimeLeft = DEFAULT_TIME_LIMIT;
  cpuTimeLeft = DEFAULT_TIME_LIMIT;
  if (window.isOnlineMode) {
    startOnlineTimer();
  } else {
    if (playerTimerEl) playerTimerEl.style.display = 'none';
    if (cpuTimerEl) cpuTimerEl.style.display = 'none';
  }

  // まじかるモードのみ、画面下にカードを描画表示してカードを配る
  document.getElementById('player-hand-area').style.display = isManosabaMode ? 'flex' : 'none';
  document.getElementById('cpu-hand-area').style.display = isManosabaMode ? 'flex' : 'none';
  targetBar.style.display = 'none';
  if (isManosabaMode) {
    if (window.isOnlineMode) {
      // オンライン対戦時：黒の手札と白の手札を別々にドローして手札重複を防ぐ
      const blackHand = drawMagics(5, playerUsedMagicIds);
      const whiteHand = drawMagics(5, cpuUsedMagicIds);

      if (window.myOnlineColor === BLACK) {
        playerMagics = blackHand; // 自分の手札（黒）
        cpuMagics = whiteHand;    // 相手の手札（白）
      } else {
        playerMagics = whiteHand; // 自分の手札（白）
        cpuMagics = blackHand;    // 相手の手札（黒）
      }
    } else if (isSpecialMode && opponentType === 'cpu') {
      playerMagics = drawMagics(5, playerUsedMagicIds);
      cpuSpecialDeck = generateSpecialMagics(specialOpponent);
      cpuMagics = cpuSpecialDeck.splice(0, 5); // デッキから5枚だけを手札にする
    } else {
      playerMagics = drawMagics(5, playerUsedMagicIds);
      cpuMagics = drawMagics(5, cpuUsedMagicIds);
    }

    createBoardDOM();  // 盤面のHTML(DOM)構造を生成
    saveHistoryState(); // メルル用に初期状態を記録

    isCPUThinking = true;
    distributeMagicsAnimation(() => {
      isCPUThinking = false;
      renderMagics(true); // 手札を描画（フリップインアニメーションあり）
      updateBoardDOM();
      margoMassCopy(() => {
        updateGameState();
        drainRemoteActionQueue();
      });
    });
    return; // アニメーション後に実行するためここで終了
  }

  createBoardDOM();  // 盤面のHTML(DOM)構造を生成
  saveHistoryState(); // メルル用に初期状態を記録
  updateBoardDOM();   // DOMに状態を同期して石を表示
  updateGameState();  // 有効手などの判定を行い、ターンを開始
}

function generateSpecialMagics(opType) {
  let initialIds = [];
  let remainingIds = [];

  if (opType === 'anan_noa') {
    if (Math.random() < 0.5) {
      initialIds = [3, 3, 3, 4, 4];
      remainingIds = [...Array(7).fill(3), ...Array(8).fill(4)];
    } else {
      initialIds = [3, 3, 4, 4, 4];
      remainingIds = [...Array(8).fill(3), ...Array(7).fill(4)];
    }
  } else if (opType === 'sherry_hanna') {
    if (Math.random() < 0.5) {
      initialIds = [10, 10, 10, 11, 11];
      remainingIds = [...Array(7).fill(10), ...Array(8).fill(11)];
    } else {
      initialIds = [10, 10, 11, 11, 11];
      remainingIds = [...Array(8).fill(10), ...Array(7).fill(11)];
    }
  } else if (opType === 'miria') {
    initialIds = Array(5).fill(6);
    remainingIds = Array(5).fill(6);
  } else if (opType === 'arisa') {
    initialIds = Array(5).fill(9);
    remainingIds = Array(5).fill(9);
  } else if (opType === 'margo') {
    initialIds = Array(5).fill(7);
    remainingIds = Array(5).fill(7);
  }

  // シャッフル
  const shuffle = arr => arr.sort(() => Math.random() - 0.5);
  const finalIds = [...shuffle(initialIds), ...shuffle(remainingIds)];

  const drawn = [];
  for (let i = 0; i < finalIds.length; i++) {
    const spell = ALL_MAGICS.find(m => m.id === finalIds[i]);
    drawn.push({ spell: { ...spell }, used: false });
  }
  return drawn;
}

/**
 * 山札から指定数ランダムに魔法を抽出します。
 * すでに使われた魔法(usedIdsSetに登録済み)は、山札から完全に除外されるためドローされません。
 */
function drawMagics(count, usedIdsSet, allowYuki = false) {
  const drawn = [];
  // 使用済みのカードを除外し、allowYukiがfalseのときは月代ユキ(ID:14)もプールから除外する
  let available = [...ALL_MAGICS].filter(m => (allowYuki || m.id !== 14) && !(usedIdsSet && usedIdsSet.has(m.id)));
  // 2人プレイ(pvp)時および特殊モード時は、相手の魔法が公開情報のため「沢渡ココ(ID:12)」を除外する
  if ((opponentType === 'pvp' && !window.isOnlineMode) || isSpecialMode) { available = available.filter(m => m.id !== 12); }

  // Fisher-Yatesシャッフルで月代ユキも他のカードと同じ確率で抽選する
  for (let i = available.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [available[i], available[j]] = [available[j], available[i]];
  }
  for (let i = 0; i < count && i < available.length; i++) {
    drawn.push({ spell: available[i], used: false });
  }

  return drawn;
}

// ==========================================
// 5. 魔法システム (UI構築・表示)
// ==========================================
/**
 * 両プレイヤーの魔法の手札（DOM）を再構築して画面に表示します。
 */
const MAGIC_IMAGES = {
  0: "img/00_back.png",
  1: "img/658_ema.png",
  2: "img/659_hiro.png",
  3: "img/660_anan.png",
  4: "img/661_noa.png",
  5: "img/662_reia.png",
  6: "img/663_miria.png",
  7: "img/664_mago.png",
  8: "img/665_nanoka.png",
  9: "img/666_arisa.png",
  10: "img/667_shelly.png",
  11: "img/668_hanna.png",
  12: "img/669_koko.png",
  13: "img/670_meruru.png",
  14: "img/000_yuki.png"
};

/**
 * 魔法の効果確認専用モーダルを表示します（スマホ長押し等）。
 * @param {object} magic - 魔法オブジェクト ({ spell: { id, name, desc } })
 * @param {boolean} isOpponent - 相手側のカード（相手手札・相手山札）かどうか
 */
function showMagicViewModal(magic, isOpponent = false) {
  if (!magic || !magic.spell) return;
  if (magicViewName) magicViewName.textContent = magic.spell.name;
  if (magicViewDesc) magicViewDesc.textContent = magic.spell.desc;
  if (magicViewImg) {
    magicViewImg.src = MAGIC_IMAGES[magic.spell.id] || MAGIC_IMAGES[0];
  }
  if (magicViewModal) {
    if (isOpponent) {
      magicViewModal.classList.add('position-center');
    } else {
      magicViewModal.classList.remove('position-center');
    }
    magicViewModal.style.display = 'flex';
  }
}

// 閲覧モーダルの指離し自動クローズ（画面上のどこで指・マウスを離しても閉じる）
if (magicViewModal) {
  const closeViewModal = () => {
    if (magicViewModal.style.display === 'flex') {
      magicViewModal.style.display = 'none';
      magicViewModal.classList.remove('position-center');
    }
  };
  window.addEventListener('touchend', closeViewModal, { passive: true });
  window.addEventListener('touchcancel', closeViewModal, { passive: true });
  window.addEventListener('mouseup', closeViewModal, { passive: true });
}

/**
 * カード要素にスマホ向けの長押し効果確認リスナーを付与します。
 * @param {HTMLElement} cardEl - カードのDOM要素
 * @param {function} getMagicFunc - 魔法オブジェクトを返す関数
 * @param {boolean} isOpponent - 相手側のカードかどうか
 */
function attachCardLongPress(cardEl, getMagicFunc, isOpponent = false) {
  let touchTimer = null;
  let startX = 0;
  let startY = 0;
  let isLongPress = false;

  cardEl.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    startX = touch.clientX;
    startY = touch.clientY;
    isLongPress = false;

    touchTimer = setTimeout(() => {
      isLongPress = true;
      const magic = getMagicFunc();
      if (magic) {
        showMagicViewModal(magic, isOpponent);
        if (window.navigator && window.navigator.vibrate) {
          try { window.navigator.vibrate(30); } catch (err) {}
        }
      }
    }, 450);
  }, { passive: true });

  cardEl.addEventListener('touchmove', (e) => {
    if (!touchTimer) return;
    const touch = e.touches[0];
    if (!isLongPress && (Math.abs(touch.clientX - startX) > 10 || Math.abs(touch.clientY - startY) > 10)) {
      clearTimeout(touchTimer);
      touchTimer = null;
    }
  }, { passive: true });

  const endHold = () => {
    if (touchTimer) {
      clearTimeout(touchTimer);
      touchTimer = null;
    }
    if (isLongPress) {
      if (magicViewModal) {
        magicViewModal.style.display = 'none';
        magicViewModal.classList.remove('position-center');
      }
      setTimeout(() => {
        isLongPress = false;
      }, 150);
    }
  };

  cardEl.addEventListener('touchend', endHold);
  cardEl.addEventListener('touchcancel', endHold);

  // 長押し後の通常タップ（click）イベントをキャプチャフェーズでキャンセル
  cardEl.addEventListener('click', (e) => {
    if (isLongPress) {
      e.preventDefault();
      e.stopImmediatePropagation();
      isLongPress = false;
    }
  }, true);

  // モバイルブラウザの画像長押しコンテキストメニューを無効化
  cardEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  });
}

// 山札のスマホ長押し効果確認リスナー登録
const deckInfo = {
  spell: {
    id: 0,
    name: "山札",
    desc: "基本的にカードをドローすることはできません。"
  }
};
const pDeckStackEl = document.getElementById('player-deck-stack');
const cDeckStackEl = document.getElementById('cpu-deck-stack');
if (pDeckStackEl) attachCardLongPress(pDeckStackEl, () => deckInfo, false);
if (cDeckStackEl) attachCardLongPress(cDeckStackEl, () => deckInfo, true);

function renderMagics(animateFlipTarget = false) {
  if (!isManosabaMode) return;

  // プレイヤー側の手札描画
  pMagicDeck.innerHTML = '';
  playerMagics.forEach((m, i) => {
    // 実際に自分が消費した魔法が他にもないか（マーゴのコピー含む）をチェック
    const checkId = getMagicTrueId(m.spell);
    const isGlobal = playerUsedMagicIds.has(checkId);

    const card = document.createElement('div');
    // すでに使われたか、グローバル制限に引っかかるなら .used クラスを付けて暗くする
    card.className = 'magic-card' + (m.used || isGlobal ? ' used' : '');
    if (animateFlipTarget === 'all') card.classList.add('flip-in');

    const img = document.createElement('img');
    img.src = MAGIC_IMAGES[m.spell.id] || MAGIC_IMAGES[0];
    img.alt = m.spell.name;
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = 'cover';
    img.style.borderRadius = '8px';
    card.appendChild(img);

    // ツールチップ（説明文ポップアップ）の追加
    const tt = document.createElement('div'); tt.className = 'magic-tooltip'; tt.textContent = m.spell.desc;
    card.appendChild(tt);
    // 長押しタップで魔法効果を確認（スマホ対応）
    attachCardLongPress(card, () => m, false);

    // カードを押したときの処理
    card.addEventListener('click', () => {
      if (gameEnded) return;
      if (m.used || isGlobal) return;

      // 相手から黒部ナノカの魔法で封鎖されている場合
      if (playerMagicBlocked > 0) {
        showModalAlert(`現在、黒部ナノカの魔法でカードの使用ができません。残り${playerMagicBlocked}ターン。`);
        return;
      }

      // 魔法が使えないタイミング（相手ターン中、CPU思考中、ターゲティング強制中など）の反応をブロック
      if (isCPUThinking || currentTurn !== playerColor || targetingState) return;
      if (window.isOnlineMode && (currentTurn !== window.myOnlineColor || currentTurn !== playerColor)) return;

      const unusableReason = getMagicUnusableReason(m.spell, false);
      if (unusableReason) {
        showModalAlert(unusableReason);
        return;
      }

      promptMagic(i); // ダイアログ表示へ
    });
    pMagicDeck.appendChild(card);
  });

  // CPU側の手札描画
  cMagicDeck.innerHTML = '';
  cpuMagics.forEach((m, i) => {
    const checkId = getMagicTrueId(m.spell);
    // 特殊モード時は同カードの複数使用が許可されているため、グローバルの使用済み判定をスキップする
    const isGlobal = (isSpecialMode && opponentType === 'cpu') ? false : cpuUsedMagicIds.has(checkId);

    const card = document.createElement('div');
    card.className = 'magic-card' + (m.used || isGlobal ? ' used' : '');

    const isFaceUp = (opponentType === 'pvp' && !window.isOnlineMode) || cpuMagicRevealed;
    if ((animateFlipTarget === 'all' || animateFlipTarget === 'cpu') && isFaceUp) card.classList.add('flip-in');

    const img = document.createElement('img');
    img.src = isFaceUp ? (MAGIC_IMAGES[m.spell.id] || MAGIC_IMAGES[0]) : MAGIC_IMAGES[0];
    img.alt = isFaceUp ? m.spell.name : "裏向きのカード";
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = 'cover';
    img.style.borderRadius = '8px';
    card.appendChild(img);
    if ((opponentType === 'pvp' && !window.isOnlineMode) || cpuMagicRevealed) {
      const tt = document.createElement('div'); tt.className = 'magic-tooltip'; tt.textContent = m.spell.desc;
      card.appendChild(tt);
      // 長押しタップで魔法効果を確認（スマホ対応・相手カードは中央表示）
      attachCardLongPress(card, () => m, true);
    }

    // 2人プレイモードではクリックを許可する
    if (opponentType === 'pvp' && !window.isOnlineMode) {
      card.addEventListener('click', () => {
        if (gameEnded) return;
        if (m.used || isGlobal) return;

        // プレイヤー2が黒部ナノカで封鎖されている場合
        if (cpuMagicBlocked > 0) {
          showModalAlert(`現在、黒部ナノカの魔法でカードの使用ができません。残り${cpuMagicBlocked}ターン。`);
          return;
        }

        if (isCPUThinking || currentTurn !== cpuColor || targetingState) return;

        const unusableReason = getMagicUnusableReason(m.spell, true);
        if (unusableReason) {
          showModalAlert(unusableReason);
          return;
        }

        promptMagic(i, true);
      });
    }
    cMagicDeck.appendChild(card);
  });
}

/**
 * 山札から手札へカードを配るアニメーションを実行します。
 * @param {function} onComplete - アニメーション完了後に呼ばれるコールバック
 */
function distributeMagicsAnimation(onComplete) {
  // 実際の枠（プレースホルダー）を先に作って座標を取得する
  pMagicDeck.innerHTML = ''; cMagicDeck.innerHTML = '';
  const pSlots = []; const cSlots = [];

  for (let i = 0; i < playerMagics.length; i++) {
    const pCard = document.createElement('div'); pCard.className = 'magic-card'; pCard.style.opacity = '0';
    const pImg = document.createElement('img');
    pImg.src = MAGIC_IMAGES[0];
    pImg.style.width = '100%'; pImg.style.height = '100%'; pImg.style.objectFit = 'cover'; pImg.style.borderRadius = '8px';
    pCard.appendChild(pImg);
    pMagicDeck.appendChild(pCard); pSlots.push(pCard);
  }
  for (let i = 0; i < cpuMagics.length; i++) {
    const cCard = document.createElement('div'); cCard.className = 'magic-card'; cCard.style.opacity = '0';
    const cImg = document.createElement('img');
    cImg.src = MAGIC_IMAGES[0];
    cImg.style.width = '100%'; cImg.style.height = '100%'; cImg.style.objectFit = 'cover'; cImg.style.borderRadius = '8px';
    cCard.appendChild(cImg);
    cMagicDeck.appendChild(cCard); cSlots.push(cCard);
  }

  // プレイヤーは左から、CPUは右から配る順序を作成
  const targets = [];
  for (let i = 0; i < playerMagics.length; i++) {
    targets.push({ slot: pSlots[i], type: 'player', idx: i });
  }
  for (let i = cpuMagics.length - 1; i >= 0; i--) {
    targets.push({ slot: cSlots[i], type: 'cpu', idx: i });
  }

  // それぞれの山札の座標を取得
  const pDeckEl = document.getElementById('player-deck-stack');
  const cDeckEl = document.getElementById('cpu-deck-stack');
  const pDeckRect = pDeckEl ? pDeckEl.getBoundingClientRect() : { left: 10, top: window.innerHeight / 2 };
  const cDeckRect = cDeckEl ? cDeckEl.getBoundingClientRect() : { left: 10, top: window.innerHeight / 2 };

  // 同時に配るため、効果音は1回だけ再生する
  shuffleSound.currentTime = 0;
  shuffleSound.play().catch(e => console.warn('シャッフル音源再生ブロック:', e));

  targets.forEach((targetObj) => {
    const flyingCard = document.createElement('div');
    flyingCard.className = 'flying-card';
    const img = document.createElement('img');

    // 配る際は常に裏面として飛んでくる
    img.src = MAGIC_IMAGES[0];

    flyingCard.appendChild(img);
    document.body.appendChild(flyingCard);

    // スタート位置（それぞれの山札）
    const deckRect = targetObj.type === 'player' ? pDeckRect : cDeckRect;
    flyingCard.style.left = `${deckRect.left}px`;
    flyingCard.style.top = `${deckRect.top}px`;
    flyingCard.style.transform = 'scale(1) rotate(0deg)';
    flyingCard.style.opacity = '1';

    // リフローを強制してアニメーションを開始させる
    void flyingCard.offsetWidth;

    // ゴール位置（プレースホルダーの場所）
    const slotRect = targetObj.slot.getBoundingClientRect();
    flyingCard.style.left = `${slotRect.left}px`;
    flyingCard.style.top = `${slotRect.top}px`;
    flyingCard.style.transform = 'scale(1) rotate(0deg)';

    // アニメーション完了後の処理 (transition: 0.4s)
    setTimeout(() => {
      flyingCard.style.opacity = '0'; // 飛んでいたカードを消す
      targetObj.slot.style.opacity = '1'; // プレースホルダーを可視化
      setTimeout(() => flyingCard.remove(), 200); // 完全に消えたらDOMから削除
    }, 400);
  });

  // すべてのカード配りが終わるまで待つ (0.4s)
  setTimeout(() => {
    pSlots.forEach(s => s.classList.add('flip-out'));

    const isCpuFaceUp = (opponentType === 'pvp' && !window.isOnlineMode) || cpuMagicRevealed;
    if (isCpuFaceUp) {
      cSlots.forEach(s => s.classList.add('flip-out'));
    }

    setTimeout(() => {
      if (onComplete) onComplete();
    }, 150);
  }, 400);
}

/**
 * 手札にあるカードをそれぞれの山札へ戻すアニメーションを実行します。
 * @param {function} onComplete - アニメーション完了後に呼ばれるコールバック
 */
function returnMagicsToDeckAnimation(onComplete) {
  const pCardsDOM = Array.from(pMagicDeck.querySelectorAll('.magic-card'));
  const cCardsDOM = Array.from(cMagicDeck.querySelectorAll('.magic-card'));

  const pDeckEl = document.getElementById('player-deck-stack');
  const cDeckEl = document.getElementById('cpu-deck-stack');
  const pDeckRect = pDeckEl ? pDeckEl.getBoundingClientRect() : { left: 10, top: window.innerHeight / 2 };
  const cDeckRect = cDeckEl ? cDeckEl.getBoundingClientRect() : { left: 10, top: window.innerHeight / 2 };

  let cardsAnimated = false;

  // 1. 全てのカードを一度裏返す(flip-out)
  pCardsDOM.forEach(c => c.classList.add('flip-out'));
  cCardsDOM.forEach(c => c.classList.add('flip-out'));

  setTimeout(() => {
    // 2. flip-outが完了したら、裏面のフライングカードを作成して山札に飛ばす
    const animateCard = (cardElement, deckRect) => {
      cardsAnimated = true;
      const flyingCard = document.createElement('div');
      flyingCard.className = 'flying-card flip-in'; // 裏面がパタンと開くように
      const cloneImg = document.createElement('img');
      cloneImg.src = MAGIC_IMAGES[0]; // 全て裏面に
      flyingCard.appendChild(cloneImg);
      document.body.appendChild(flyingCard);

      const slotRect = cardElement.getBoundingClientRect();
      flyingCard.style.left = `${slotRect.left}px`;
      flyingCard.style.top = `${slotRect.top}px`;
      flyingCard.style.transform = 'scale(1) rotate(0deg)';
      flyingCard.style.opacity = '1';

      cardElement.style.opacity = '0';

      setTimeout(() => {
        flyingCard.classList.remove('flip-in');
        void flyingCard.offsetWidth;

        // ゴール位置（山札）: サイズは小さくせず scale(1) のまま
        flyingCard.style.left = `${deckRect.left}px`;
        flyingCard.style.top = `${deckRect.top}px`;
        flyingCard.style.transform = 'scale(1) rotate(0deg)';

        setTimeout(() => {
          flyingCard.style.opacity = '0';
          setTimeout(() => flyingCard.remove(), 200);
        }, 400);
      }, 150);
    };

    pCardsDOM.forEach(c => animateCard(c, pDeckRect));
    cCardsDOM.forEach(c => animateCard(c, cDeckRect));

    if (cardsAnimated) {
      setTimeout(() => { // flip-in完了を待つ
        shuffleSound.currentTime = 0;
        shuffleSound.play().catch(e => console.warn(e));
        setTimeout(() => { // 山札への移動完了を待つ
          if (onComplete) onComplete();
        }, 400);
      }, 150);
    } else {
      if (onComplete) onComplete();
    }
  }, 150); // DOMカードのflip-outを待つ
}

/**
 * 魔法を使用するかどうかの確認ダイアログを開きます。
 */
function getMagicUnusableReason(spell, isCpuDeck = false) {
  const myColor = isCpuDeck ? cpuColor : playerColor;
  const opColor = isCpuDeck ? playerColor : cpuColor;

  if (spell.id === 3 || spell.requiresTarget === 'valid_opponent') {
    const currentOpMoves = getValidMoves(opColor);
    const futureOpMoves = getValidMovesForBoard(getBoardAfterNextFire(), opColor);
    if (futureOpMoves.length === 0) {
      if (currentOpMoves.length > 0) {
        return "次のターンに石が消失するため、相手に置けるマスがなくなり夏目アンアンの魔法は使用できません。";
      }
      return "現在、相手に置けるマスがないため、夏目アンアンの魔法は使用できません。";
    }
  }

  if (spell.id === 6 || spell.requiresTarget === 'miria_1') {
    const myStone = getRandomStone(myColor);
    const opStone = getRandomStone(opColor);
    if (!myStone || !opStone) {
      return "盤面上に入れ替える石が存在しないため、佐伯ミリアの魔法は使用できません。";
    }
  }

  if (spell.requiresTarget === 'stone' || spell.requiresTarget === 'cell' || spell.requiresTarget === 'hanna_1') {
    const anyStone = getRandomStone(BLACK) || getRandomStone(WHITE);
    if (!anyStone) {
      return "盤面に石が存在しないため、この魔法は使用できません。";
    }
  }

  if (spell.id === 7 && !isCopiedSpell(spell)) {
    const targetDeck = isCpuDeck ? playerMagics : cpuMagics;
    const targetGlobal = isCpuDeck ? playerUsedMagicIds : cpuUsedMagicIds;
    const u = targetDeck.filter(m => {
      if (m.used) return false;
      if (!isCpuDeck && isSpecialMode && opponentType === 'cpu') return true;
      const trueId = getMagicTrueId(m.spell);
      return !targetGlobal.has(trueId);
    });
    if (u.length === 0) {
      return "コピーできる対象がいません。";
    }
  }

  return null;
}

function cancelTargeting() {
  targetingState = null;
  activeMagicIndex = null;
  targetingCache = null;
  activeYukiChosenSpell = null;
  if (targetBar) targetBar.style.display = 'none';
  if (colorSelectModal) colorSelectModal.style.display = 'none';

  document.querySelectorAll('.opponent-valid-move').forEach(el => el.classList.remove('opponent-valid-move'));
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (specialStones[r] && (specialStones[r][c] === 'selected' || specialStones[r][c] === 'swapped')) {
        specialStones[r][c] = null;
      }
    }
  }
  updateBoardDOM();
  updateGameState();
}

document.getElementById('btn-cancel-targeting')?.addEventListener('click', cancelTargeting);

function promptMagic(index, isCpuDeck = false) {
  const magic = isCpuDeck ? cpuMagics[index] : playerMagics[index];
  activeMagicIndex = index; // 選択された魔法が何番目なのかを一時記憶
  activeMagicIsCpuDeck = isCpuDeck;
  magicConfirmName.textContent = magic.spell.name;
  magicConfirmDesc.textContent = magic.spell.desc;

  if (magicConfirmImg) {
    const isFaceUp = !isCpuDeck || (opponentType === 'pvp' && !window.isOnlineMode) || cpuMagicRevealed;
    magicConfirmImg.src = isFaceUp ? (MAGIC_IMAGES[magic.spell.id] || MAGIC_IMAGES[0]) : MAGIC_IMAGES[0];
  }

  magicConfirmModal.style.display = 'flex';
}

// 確認ダイアログの「やめる」ボタン
btnCancelMagic.addEventListener('click', () => {
  magicConfirmModal.style.display = 'none';
  activeMagicIndex = null;
});

// 確認ダイアログの「使用する」ボタン
btnConfirmMagic.addEventListener('click', () => {
  magicConfirmModal.style.display = 'none';
  const index = activeMagicIndex;
  const isCpuMode = activeMagicIsCpuDeck;
  const magic = isCpuMode ? cpuMagics[index] : playerMagics[index];

  if (!magic) return;

  const unusableReason = getMagicUnusableReason(magic.spell, isCpuMode);
  if (unusableReason) {
    showModalAlert(unusableReason);
    activeMagicIndex = null;
    return;
  }

  // 月代ユキ(ID:14)の場合は、既存の13種類の魔法から選択するモーダルを表示
  if (magic.spell.id === 14) {
    openYukiSelectModal(index, isCpuMode);
    return;
  }

  if (magic.spell.requiresTarget) {
    // もしその魔法が「対象を指定する必要がある魔法」なら、ターゲティングモードに移行する
    targetingState = magic.spell.requiresTarget;
    targetInfo.textContent = `${magic.spell.name}：` + getTargetingPromptText(targetingState);
    targetBar.style.display = 'block'; // 画面上部に操作指示バーを出す

    // 【夏目アンアン】特別処理：次のターンの石消失を考慮し、相手が置けるマスを一時的に赤く光らせて見えるようにする
    if (targetingState === 'valid_opponent') {
      const targetOpponent = isCpuMode ? playerColor : cpuColor;
      const opMoves = getValidMovesForBoard(getBoardAfterNextFire(), targetOpponent);
      opMoves.forEach(m => {
        const idx = m.r * COLS + m.c;
        if (boardEl.children[idx]) boardEl.children[idx].classList.add('opponent-valid-move');
      });
    }
  } else {
    // ターゲティングが不要な魔法なら、そのまま直ちに効果を実行（発動）する
    executeMagicLogic(magic.spell.id, isCpuMode, index);
  }
});

// ==========================================
// 月代ユキ（■■）：13枚選択＆確認モーダル制御
// ==========================================
let yukiPendingSpell = null;

function getSpellShortName(spellId) {
  if (typeof MAGIC_GALLERY_DATA !== 'undefined') {
    const info = MAGIC_GALLERY_DATA.find(g => g.id === spellId);
    if (info && info.spellName) return info.spellName;
  }
  const sp = ALL_MAGICS.find(m => m.id === spellId);
  return sp ? sp.name : "魔法";
}

function openYukiSelectModal(index, isCpuMode) {
  const modal = document.getElementById('yuki-select-modal');
  const grid = document.getElementById('yuki-select-grid');
  if (!modal || !grid) return;

  activeMagicIndex = index;
  activeMagicIsCpuDeck = isCpuMode;
  yukiPendingSpell = null;
  grid.innerHTML = '';

  const baseSpells = ALL_MAGICS.filter(m => m.id >= 1 && m.id <= 13);
  baseSpells.forEach(spell => {
    const card = document.createElement('div');
    const unusableReason = getMagicUnusableReason(spell, isCpuMode);
    card.className = 'yuki-select-card' + (unusableReason ? ' unusable' : '');

    const img = document.createElement('img');
    img.src = MAGIC_IMAGES[spell.id] || MAGIC_IMAGES[0];
    img.alt = spell.name;
    card.appendChild(img);

    const tt = document.createElement('div');
    tt.className = 'magic-tooltip';
    tt.textContent = `${spell.name}：${spell.desc}`;
    card.appendChild(tt);

    card.addEventListener('click', () => {
      const reason = getMagicUnusableReason(spell, isCpuMode);
      if (reason) {
        showModalAlert(reason);
        return;
      }
      openYukiConfirmModal(spell);
    });

    grid.appendChild(card);
  });

  modal.style.display = 'flex';
}

function openYukiConfirmModal(spell) {
  const confirmModal = document.getElementById('yuki-confirm-modal');
  const titleEl = document.getElementById('yuki-confirm-title');
  const questionEl = document.getElementById('yuki-confirm-question');
  const imgEl = document.getElementById('yuki-confirm-img');
  const descEl = document.getElementById('yuki-confirm-desc');
  if (!confirmModal) return;

  yukiPendingSpell = spell;
  const shortName = getSpellShortName(spell.id);

  if (titleEl) titleEl.textContent = spell.name;
  if (questionEl) questionEl.textContent = `${shortName}の魔法を使用しますか？`;
  if (imgEl) imgEl.src = MAGIC_IMAGES[spell.id] || MAGIC_IMAGES[0];
  if (descEl) descEl.textContent = spell.desc;

  confirmModal.style.display = 'flex';
}

document.getElementById('btn-cancel-yuki-select')?.addEventListener('click', () => {
  const modal = document.getElementById('yuki-select-modal');
  if (modal) modal.style.display = 'none';
  yukiPendingSpell = null;
  activeYukiChosenSpell = null;
  activeMagicIndex = null;
});

document.getElementById('btn-cancel-yuki-confirm')?.addEventListener('click', () => {
  const confirmModal = document.getElementById('yuki-confirm-modal');
  if (confirmModal) confirmModal.style.display = 'none';
  yukiPendingSpell = null;
});

document.getElementById('btn-use-yuki-confirm')?.addEventListener('click', () => {
  const confirmModal = document.getElementById('yuki-confirm-modal');
  const selectModal = document.getElementById('yuki-select-modal');
  if (confirmModal) confirmModal.style.display = 'none';
  if (selectModal) selectModal.style.display = 'none';

  const spell = yukiPendingSpell;
  const index = activeMagicIndex;
  const isCpuMode = activeMagicIsCpuDeck;
  yukiPendingSpell = null;

  if (!spell || index === null) return;

  const reason = getMagicUnusableReason(spell, isCpuMode);
  if (reason) {
    showModalAlert(reason);
    activeYukiChosenSpell = null;
    activeMagicIndex = null;
    return;
  }

  activeYukiChosenSpell = spell;

  if (spell.requiresTarget) {
    targetingState = spell.requiresTarget;
    targetInfo.textContent = `${spell.name}：` + getTargetingPromptText(targetingState);
    targetBar.style.display = 'block';

    if (targetingState === 'valid_opponent') {
      const targetOpponent = isCpuMode ? playerColor : cpuColor;
      const opMoves = getValidMovesForBoard(getBoardAfterNextFire(), targetOpponent);
      opMoves.forEach(m => {
        const idx = m.r * COLS + m.c;
        if (boardEl.children[idx]) boardEl.children[idx].classList.add('opponent-valid-move');
      });
    }
  } else {
    executeMagicLogic(spell.id, isCpuMode, index);
  }
});

// 魔法ごとに要求される指示テキストを返す関数
function getTargetingPromptText(state) {
  if (state === 'valid_opponent') return "相手が置けるマスを1つ指定してください。";
  if (state === 'miria_1') return "入れ替える【自分の石】をクリックしてください。";
  if (state === 'hanna_1') return "移動する【盤面上の石】をクリックしてください。";
  return "";
}

// ==========================================
// 6. 魔法の実行と反映ロジック
// ==========================================
/**
 * 魔法の消費判定（使用回数の加算など）を確定させ、魔法の効果を実行します。
 * @param {number} index - 使った手札のインデックス
 * @param {boolean} casterIsCpu - 使用者がCPUかどうか
 * @param {function} logicCallback - 実際の魔法の効果を適用する処理関数
 * @param {boolean} isMargo - このロジックが「宝生マーゴ（コピー動作）」の初動によるものかどうか
 */
function commitMagic(index, casterIsCpu, logicCallback, isMargo = false) {
  const magic = casterIsCpu ? cpuMagics[index] : playerMagics[index];
  const yukiChosen = (!casterIsCpu || opponentType === 'pvp') ? activeYukiChosenSpell : window.cpuYukiChosenSpell;
  const isYukiMargoCopy = !!(yukiChosen && yukiChosen.id === 7);
  const isMargoCopyAction = isMargo || isYukiMargoCopy || (magic && magic.spell && magic.spell.id === 7 && !isCopiedSpell(magic.spell));
  const executedSpellId = yukiChosen ? yukiChosen.id : (magic && magic.spell ? magic.spell.id : 0);

  if (!casterIsCpu) {
    window.lastUsedSpellId = magic.spell.id;
    window.lastUsedSpellName = magic.spell.name;
    window.lastUsedMagicIndex = index;
    if (yukiChosen) {
      window.lastYukiChosenSpellId = yukiChosen.id;
      window.lastYukiChosenSpellName = getSpellShortName(yukiChosen.id);
    } else {
      window.lastYukiChosenSpellId = null;
      window.lastYukiChosenSpellName = null;
    }
    // ノア(4)・ミリア(6)・ハンナ(11)以外の魔法を使用した場合はマーゴのカウンター対象をクリア
    if (!isMargoCopyAction && ![4, 6, 11].includes(executedSpellId)) {
      playerLastActionableMagic = null;
    }
    // プレイヤーが魔法を使用した場合は1手戻るを無効化
    undoSnapshot = null;
    pendingUndoSnapshot = null;
    updateUndoButtonUI();
    updateGalleryButtonUI();
  }

  playMagicSound(executedSpellId);

  const trueId = getMagicTrueId(magic.spell);

  if (!isMargoCopyAction) {
    if (casterIsCpu) {
      magic.used = true;
      cpuUsedMagicIds.add(trueId);
    } else {
      magic.used = true;
      playerUsedMagicIds.add(trueId);
    }
  }

  activeYukiChosenSpell = null;
  window.cpuYukiChosenSpell = null;

  document.querySelectorAll('.opponent-valid-move').forEach(el => el.classList.remove('opponent-valid-move'));

  let isAsync = false;
  if (logicCallback) {
    isAsync = logicCallback() === 'async';
  }

  if (isAsync) return;

  if (isMargoCopyAction) {
    if (casterIsCpu) {
      cpuMagics[index].used = false;
      cpuUsedMagicIds.delete(trueId);
    } else {
      playerMagics[index].used = false;
      playerUsedMagicIds.delete(trueId);
    }

    if (window.isOnlineMode && window.netSendAction) {
      window.netSendAction({
        type: 'magic_margo_copy',
        spellId: window.lastUsedSpellId || 7,
        spellName: window.lastUsedSpellName || "宝生マーゴ（モノマネ）",
        yukiChosenSpellId: window.lastYukiChosenSpellId || null,
        yukiChosenSpellName: window.lastYukiChosenSpellName || null,
        copiedCardName: window.lastCopiedCardName || null,
        boardJson: JSON.stringify(board),
        fireStatesJson: JSON.stringify(fireStates),
        specialStonesJson: JSON.stringify(specialStones),
        usedIndex: index,
        forcedOpponentMove: forcedOpponentMove,
        bannedOpponentMove: bannedOpponentMove,
        myMagicBlocked: playerMagicBlocked,
        opMagicBlocked: cpuMagicBlocked,
        casterPlayerMagicsJson: JSON.stringify(playerMagics),
        casterCpuMagicsJson: JSON.stringify(cpuMagics),
        casterPlayerUsedIds: Array.from(playerUsedMagicIds),
        casterCpuUsedIds: Array.from(cpuUsedMagicIds),
        timeLeft: playerTimeLeft
      });
    }
    window.lastCopiedCardName = null;
    window.lastYukiChosenSpellId = null;
    window.lastYukiChosenSpellName = null;

    renderMagics();

    if (!casterIsCpu || opponentType === 'pvp') {
      activeMagicIndex = null;
      targetBar.style.display = 'none';
      targetingState = null;
      currentTurn = casterIsCpu ? cpuColor : playerColor;
      applyTurnMoveConstraints(true);
      updateBoardDOM();
      updateTurnUI();
    } else {
      makeCPUMovePlacement();
    }
  } else {
    renderMagics();
    endMagicTurn();
  }
}

/**
 * 魔法によるアクションが完了した後、ターンを相手へ渡す処理。
 */
function endMagicTurn() {
  lastPlacedMove = { type: 'magic', player: currentTurn }; // 今回のターンは「魔法を使った」として履歴に残す
  currentMoveHistory += "XX"; // 魔法使用で定石から外れる

  // もし前のターンでメルルの制約（打てないマス）が生まれていた場合、自分の番が終わるのでその制約を解除する
  if (bannedOpponentMove && currentTurn === bannedOpponentMove.player) bannedOpponentMove = null;
  // もし前のターンでアンアンの制約（指定されたマス）が生まれていた場合、自分の番が終わるのでその制約を解除する
  if (forcedOpponentMove && (forcedOpponentMove.player === undefined || currentTurn === forcedOpponentMove.player)) forcedOpponentMove = null;

  targetingState = null;
  activeMagicIndex = null;
  targetBar.style.display = 'none';
  isCPUThinking = false;

  // ターンを交代
  // オンライン対戦時は魔法の効果結果を相手に同期送信
  if (window.isOnlineMode && window.netSendAction) {
    window.netSendAction({
      type: 'magic',
      spellId: window.lastUsedSpellId || 0,
      spellName: window.lastUsedSpellName || "魔法",
      yukiChosenSpellId: window.lastYukiChosenSpellId || null,
      yukiChosenSpellName: window.lastYukiChosenSpellName || null,
      deletedCardName: window.lastDeletedCardName || null,
      disabledCardName: window.lastDisabledCardName || null,
      boardJson: JSON.stringify(board),
      fireStatesJson: JSON.stringify(fireStates),
      specialStonesJson: JSON.stringify(specialStones),
      board: board,
      fireStates: fireStates,
      specialStones: specialStones,
      usedIndex: window.lastUsedMagicIndex,
      forcedOpponentMove: forcedOpponentMove,
      bannedOpponentMove: bannedOpponentMove,
      myMagicBlocked: playerMagicBlocked,
      opMagicBlocked: cpuMagicBlocked,
      casterPlayerMagicsJson: JSON.stringify(playerMagics),
      casterCpuMagicsJson: JSON.stringify(cpuMagics),
      casterPlayerMagics: playerMagics,
      casterCpuMagics: cpuMagics,
      casterPlayerUsedIds: Array.from(playerUsedMagicIds),
      casterCpuUsedIds: Array.from(cpuUsedMagicIds),
      timeLeft: playerTimeLeft
    });
  }
  window.lastDeletedCardName = null;
  window.lastDisabledCardName = null;
  window.lastYukiChosenSpellId = null;
  window.lastYukiChosenSpellName = null;
  currentTurn = currentTurn === BLACK ? WHITE : BLACK;
  updateGameState(); // ボードの状態を評価して相手の処理へ
}

/**
 * 非ターゲティング魔法(requiresTarget=false)の実際の効果を内包したコントローラーです（プレイヤー用）。
 */
function executeMagicLogic(magicId, casterIsCpu, index) {
  const isMargoCopyAction = (magicId === 7);
  commitMagic(index, casterIsCpu, () => {
    switch (magicId) {
      case 1: { // 桜羽エマ: 相手の魔法をカードごと物理的に1枚打ち消す（実質的に手札を4枚にする）。
        const targetDeck = casterIsCpu ? playerMagics : cpuMagics;
        const targetGlobal = casterIsCpu ? playerUsedMagicIds : cpuUsedMagicIds;
        const u = targetDeck.map((m, i) => ({ i, id: (getMagicTrueId(m.spell)), used: m.used })).filter(m => {
          if (m.used) return false;
          if (!casterIsCpu && isSpecialMode && opponentType === 'cpu') return true;
          return !targetGlobal.has(m.id);
        });
        if (u.length > 0) {
          const chosen = u[Math.floor(Math.random() * u.length)];
          const targetCard = targetDeck[chosen.i];
          const deletedName = targetCard && targetCard.spell ? targetCard.spell.name : "魔法";
          targetDeck.splice(chosen.i, 1);
          window.lastDeletedCardName = deletedName;

          const isOpponentHandVisible = (opponentType === 'pvp' && !window.isOnlineMode) || cpuMagicRevealed;
          let targetName = "相手";
          if (window.isOnlineMode) {
            targetName = window.formatDisplayName ? window.formatDisplayName(window.remotePlayerName) : "相手";
          } else if (opponentType === 'pvp') {
            targetName = casterIsCpu ? "プレイヤー1" : "プレイヤー2";
          }

          if (isOpponentHandVisible) {
            showModalAlert(`桜羽エマの魔法により、${targetName}の魔法「<strong>${deletedName}</strong>」を消滅させました！`);
          } else {
            showModalAlert(`桜羽エマの魔法により、${targetName}の魔法カードを1枚消滅させました！`);
          }
        }
        break;
      }
      case 2: { // 二階堂ヒロ: 自分と相手の魔法をそれぞれの状態で引き直す。
        playerMagics = drawMagics(playerMagics.length, playerUsedMagicIds, !casterIsCpu);
        if (isSpecialMode && opponentType === 'cpu') {
          cpuMagics = cpuSpecialDeck.splice(0, cpuMagics.length);
        } else {
          cpuMagics = drawMagics(cpuMagics.length, cpuUsedMagicIds);
        }
        // まずカードを山札へ戻すアニメーションを実行
        isCPUThinking = true;
        returnMagicsToDeckAnimation(() => {
          distributeMagicsAnimation(() => {
            isCPUThinking = false;
            renderMagics('all');
            updateBoardDOM();
            margoMassCopy(() => {
              endMagicTurn();
            });
          });
        });
        return 'async'; // 同期的な処理をスキップするフラグ
      }
      // case 3, 4, 6, 9, 11 (アンアン、ノア、ミリア、アリサ、ハンナ等) は全て「対象選択モード」内で実行されるためここには来ない
      case 5: { // 蓮見レイア: 相手の手札の魔法1つをランダムで使用済み（使用不可）にする。
        const targetDeck = casterIsCpu ? playerMagics : cpuMagics;
        const targetGlobal = casterIsCpu ? playerUsedMagicIds : cpuUsedMagicIds;
        const u = targetDeck.filter(m => {
          if (m.used) return false;
          if (!casterIsCpu && isSpecialMode && opponentType === 'cpu') return true;
          const trueId = getMagicTrueId(m.spell);
          return !targetGlobal.has(trueId);
        });
        if (u.length > 0) {
          const targetCard = u[Math.floor(Math.random() * u.length)];
          targetCard.used = true;
          // 再ドロー時にも復活しないよう完全に使用済みにする（マーゴでコピーしたカードなら7、通常カードなら本来のID）
          const disabledTrueId = getMagicTrueId(targetCard.spell);
          targetGlobal.add(disabledTrueId);
          window.lastDisabledCardName = targetCard && targetCard.spell ? targetCard.spell.name : "魔法";
        }
        break;
      }
      case 7: { // 宝生マーゴ: 相手の未使用カードを一つコピーして、自分のカードへ上書きする
        const targetDeck = casterIsCpu ? playerMagics : cpuMagics;
        const targetGlobal = casterIsCpu ? playerUsedMagicIds : cpuUsedMagicIds;
        const myDeck = casterIsCpu ? cpuMagics : playerMagics;
        const u = targetDeck.filter(m => {
          if (m.used) return false;
          if (!casterIsCpu && isSpecialMode && opponentType === 'cpu') return true;
          const trueId = getMagicTrueId(m.spell);
          return !targetGlobal.has(trueId);
        });
        if (u.length > 0) {
          const cp = u[Math.floor(Math.random() * u.length)].spell; // コピー元の実体をクローン
          const baseName = stripCopyPrefix(cp.name);
          const curSpell = myDeck[index] && myDeck[index].spell;
          const isYukiOrigin = curSpell && (curSpell.name.startsWith('月代ユキ→') || (curSpell.id === 14 && !curSpell.name.startsWith('宝生マーゴ→')));
          const prefix = isYukiOrigin ? '月代ユキ→' : '宝生マーゴ→';
          myDeck[index].spell = { ...cp, name: `${prefix}${baseName}` };
          window.lastCopiedCardName = cp.name;
        } else {
          showModalAlert("コピーできる対象がいません。");
        }
        break;
      }
      case 8: // 黒部ナノカ: 相手の次のターンに強制フラグを立て、魔法を使えなくする。
        if (casterIsCpu) playerMagicBlocked = 3; else cpuMagicBlocked = 3;
        break;
      case 10: { // 橘シェリー: 石の総数を保持しつつ、完全にランダムな座標へ盤面ごと再配置する大技。
        specialStones = Array(ROWS).fill().map(() => Array(COLS).fill(null)); // 特殊効果の初期化
        let bs = 0, ws = 0; const coords = [];
        // 現在の石を回収
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
          if (board[r][c] === BLACK) bs++; if (board[r][c] === WHITE) ws++;
          if (board[r][c] !== EMPTY) coords.push({ r, c });
        }
        coords.sort(() => Math.random() - 0.5); // 座標をシャッフル
        coords.forEach((p, i) => board[p.r][p.c] = i < bs ? BLACK : WHITE); // 元の数だけ白/黒をバラ撒く
        break;
      }
      case 12: { // 沢渡ココ: 相手の手札を見る
        cpuMagicRevealed = true;

        // 相手のカードを回転させて見せるアニメーション
        const cCards = cMagicDeck.querySelectorAll('.magic-card');
        if (cCards.length > 0) {
          cCards.forEach(c => c.classList.add('flip-out'));
          isCPUThinking = true;
          setTimeout(() => {
            isCPUThinking = false;
            renderMagics('cpu'); // flip-inで描画される (CPUのみ)
            endMagicTurn();
          }, 150);
          return 'async';
        }
        break;
      }
      case 13: { // 氷上メルル: 履歴配列から2手前(自分にとって直前の盤面)の状況を引っ張り出して復元する。
        if (magicHistory.length >= 2) {
          // 1手前（相手の打った状況）。このアクションの座標を相手に禁止させるために取得
          const stateBeforeMyTurn = magicHistory.pop();
          const opAction = stateBeforeMyTurn.lastAction;

          // 2手前（自分が打つ前の状況＝つまりいま巻き戻したい盤面）
          const dest = magicHistory.pop();
          board = JSON.parse(JSON.stringify(dest.board));
          fireStates = JSON.parse(JSON.stringify(dest.fireStates));
          specialStones = JSON.parse(JSON.stringify(dest.specialStones));
          lastPlacedMove = dest.lastAction;
          currentMoveHistory = dest.moveSequence || "";

          // もし相手が直前に石を打っていたのであれば、そのマスへの禁止令（banned）を登録する
          if (opAction && opAction.r !== undefined) {
            bannedOpponentMove = { r: opAction.r, c: opAction.c, player: opAction.player };
          }
        } else {
          // まだゲームが始まったばかりで巻き戻せない場合
          showModalAlert("氷上メルル：戻る履歴が足りませんでした（不発）");
        }
        break;
      }
    }
  }, magicId === 7 /* マーゴの場合は isMargo=true として送信 */);
}

// ==========================================
// 7. ターゲティング（盤面クリックで対象を選ぶ）処理
// ==========================================
/**
 * 魔法の対象を選択している「ターゲティング状態」中のクリックされたマスの処理ロジックです。
 */
function handleTargetingClick(r, c) {
  const v = board[r][c]; // クリックした場所の石の状態
  const myColor = activeMagicIsCpuDeck ? cpuColor : playerColor;
  const opColor = activeMagicIsCpuDeck ? playerColor : cpuColor;

  if (targetingState === 'valid_opponent') { // 夏目アンアン
    const currentOpMoves = getValidMoves(opColor);
    const futureOpMoves = getValidMovesForBoard(getBoardAfterNextFire(), opColor);
    // 次のターンで石が消失することを考慮して置ける場所かどうか判定
    if (!futureOpMoves.find(m => m.r === r && m.c === c)) {
      if (currentOpMoves.find(m => m.r === r && m.c === c)) {
        showModalAlert("次のターンに石が消失するため、そのマスを指定することはできません。");
      } else {
        showModalAlert("有効なマスではありません。");
      }
      return;
    }
    forcedOpponentMove = { r, c, player: opColor };

    // 多重動作防止のため、魔法のインデックスをローカルに確保して全体を無効化する
    const idx = activeMagicIndex;
    activeMagicIndex = null;
    targetingCache = null;
    commitMagic(idx, activeMagicIsCpuDeck, null);
  }
  else if (targetingState === 'stone') { // 城ケ崎ノア
    // 石がある場所のみ許可し、その後に表示されるカラー選択の中間ダイアログを開く
    if (v === EMPTY) { showModalAlert("石を選択してください。"); return; }
    targetingCache = { r, c, fromColor: v, toColor: v === BLACK ? WHITE : BLACK };
    const colorSelectMsg = document.getElementById('color-select-message');
    if (colorSelectMsg) {
      if (v === BLACK) {
        colorSelectMsg.innerHTML = "指定した<strong>黒石</strong>を<strong>白石</strong>に変更しますか？";
      } else {
        colorSelectMsg.innerHTML = "指定した<strong>白石</strong>を<strong>黒石</strong>に変更しますか？";
      }
    }
    colorSelectModal.style.display = 'flex';
  }
  else if (targetingState === 'miria_1') { // 佐伯ミリア 第1選択
    // まず自分の石を選ぶ
    if (v !== myColor) { showModalAlert("自分の石を選択してください。"); return; }
    targetingCache = { r1: r, c1: c }; targetingState = 'miria_2';
    targetInfo.textContent = "佐伯ミリア：入れ替える【相手の石】を選択してください。";

    // 即座に選んだ石が黄色く光る演出をオンにする
    specialStones[r][c] = 'swapped';
    const disc = document.getElementById(`disc-${r}-${c}`);
    if (disc) disc.classList.add('swapped-stone-effect');
  }
  else if (targetingState === 'miria_2') { // 佐伯ミリア 第2選択
    // 相手の石を選んで、最終気に入れ替える
    if (v !== opColor) { showModalAlert("相手の石を選択してください。"); return; }

    // 両方の石をスワップする
    board[r][c] = myColor;
    board[targetingCache.r1][targetingCache.c1] = opColor;

    // 入れ替えた石の両方を黄色く光らせるマークをつける
    specialStones[r][c] = 'swapped';
    specialStones[targetingCache.r1][targetingCache.c1] = 'swapped';

    if (!activeMagicIsCpuDeck) {
      playerLastActionableMagic = { id: 6, r1: targetingCache.r1, c1: targetingCache.c1, r2: r, c2: c };
    }

    const idx = activeMagicIndex;
    activeMagicIndex = null;
    targetingCache = null;
    commitMagic(idx, activeMagicIsCpuDeck, null);
  }
  else if (targetingState === 'cell') { // 紫藤アリサ
    if (v === EMPTY) { showModalAlert("石のある場所を選択してください。"); return; }
    if (fireStates.find(f => f.r === r && f.c === c)) { showModalAlert("既に発火している石です。別の石を選んでください。"); return; }
    applyFire(r, c);
    const idx = activeMagicIndex;
    activeMagicIndex = null;
    targetingCache = null;
    commitMagic(idx, activeMagicIsCpuDeck, null);
  }
  else if (targetingState === 'hanna_1') { // 遠野ハンナ 第1選択
    if (v === EMPTY) { showModalAlert("石を選択してください。"); return; }
    targetingCache = { r1: r, c1: c, col: v }; targetingState = 'hanna_2';
    targetInfo.textContent = "遠野ハンナ：移動先の空きマスを選択してください。";

    // 選択した石が即座に青く光る
    specialStones[r][c] = 'selected';
    const disc = document.getElementById(`disc-${r}-${c}`);
    if (disc) disc.classList.add('moved-stone-effect');
  }
  else if (targetingState === 'hanna_2') { // 遠野ハンナ 第2選択
    if (v !== EMPTY) { showModalAlert("空きマスを選択してください。"); return; }

    board[r][c] = targetingCache.col; // 選んだ空きマスへ移動
    board[targetingCache.r1][targetingCache.c1] = EMPTY; // 元いた場所は消える

    // 動いた先は青くし、空いた空きマスは点線のトレースを出す
    specialStones[r][c] = 'moved';
    specialStones[targetingCache.r1][targetingCache.c1] = 'moved-from';

    if (!activeMagicIsCpuDeck) {
      playerLastActionableMagic = { id: 11, r1: targetingCache.r1, c1: targetingCache.c1, r2: r, c2: c, col: targetingCache.col };
    }

    const idx = activeMagicIndex;
    activeMagicIndex = null;
    targetingCache = null;
    commitMagic(idx, activeMagicIsCpuDeck, null);
  }
}

// 城ケ崎ノアにおけるカラー選択確認ダイアログの「変更する」ボタンの処理
const btnColorConfirm = document.getElementById('btn-color-confirm');
if (btnColorConfirm) {
  btnColorConfirm.addEventListener('click', () => {
    if (activeMagicIndex === null || !targetingCache) return;
    colorSelectModal.style.display = 'none';
    const r = targetingCache.r;
    const c = targetingCache.c;
    const origColor = targetingCache.fromColor;
    const newColor = targetingCache.toColor;
    board[r][c] = newColor;
    specialStones[r][c] = 'changed'; // 紫に光らせる記録
    if (!activeMagicIsCpuDeck) {
      playerLastActionableMagic = { id: 4, r, c, originalColor: origColor };
    }
    const idx = activeMagicIndex;
    activeMagicIndex = null;
    targetingCache = null;
    commitMagic(idx, activeMagicIsCpuDeck, null);
  });
}

// 城ケ崎ノアにおけるカラー選択確認ダイアログの「キャンセル」ボタンの処理
const btnColorCancel = document.getElementById('btn-color-cancel');
if (btnColorCancel) {
  btnColorCancel.addEventListener('click', () => {
    colorSelectModal.style.display = 'none';
    targetingCache = null;
  });
}

// モーダル背景タップでもキャンセル可能にする
if (colorSelectModal) {
  colorSelectModal.addEventListener('click', (e) => {
    if (e.target === colorSelectModal) {
      colorSelectModal.style.display = 'none';
      targetingCache = null;
    }
  });
}

/**
 * 紫藤アリサの着火魔法を適用し、指定したマスを3ターンの間「発火状態」にします。
 */
function applyFire(r, c) {
  fireStates.push({ r, c, turns: 4 }); // 次のターン減るため4を初期値に
}

// ==========================================
// 8. 盤面描画・更新とオセロ基本処理
// ==========================================
/**
 * 盤面のDIVを8x8=64個生成してHTMLに埋め込みます。
 */
function createBoardDOM() {
  boardEl.innerHTML = '';
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = document.createElement('div'); cell.className = 'cell'; cell.dataset.r = r; cell.dataset.c = c;
      cell.addEventListener('click', () => handleCellClick(r, c)); // クリックした時用のイベント

      // b2, f2, b6, f6 の右下に星（黒い丸）を配置
      if ((r === 1 || r === 5) && (c === 1 || c === 5)) {
        cell.classList.add('has-star');
        const star = document.createElement('div');
        star.className = 'board-star';
        cell.appendChild(star);
      }

      boardEl.appendChild(cell);
    }
  }
}

/**
 * JavaScript内部の「board（二次元配列）」の情報を、ブラウザ（DOM全体）へ反映させます。
 */
function updateBoardDOM() {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = getCellEl(r, c); const val = board[r][c];

      // もしこのマスがアリサの魔法で燃えていたら、発火エフェクトを付ける
      if (fireStates.find(f => f.r === r && f.c === c)) cell.classList.add('on-fire'); else cell.classList.remove('on-fire');

      // もしこのマスがハンナの魔法で抜け出た後の空間なら、移動元の軌跡エフェクトを付ける
      if (specialStones[r][c] === 'moved-from') cell.classList.add('moved-from-effect'); else cell.classList.remove('moved-from-effect');

      let dc = cell.querySelector('.disc-container'); // このマスに乗っている石を探す
      if (val !== EMPTY) {
        let disc;
        if (!dc) {
          // 何もない空白マスに石が新しく置かれた場合、即座に生成する
          dc = document.createElement('div'); dc.className = 'disc-container new';
          disc = document.createElement('div'); disc.id = `disc-${r}-${c}`;
          dc.appendChild(disc); cell.appendChild(dc);
        } else {
          // すでに昔からあれば、その石の要素をそのまま持ってくる
          disc = document.getElementById(`disc-${r}-${c}`);
        }

        // 指定された色にクラスを付与(黒なら'is-black', 白なら'is-white')
        if (disc) {
          disc.className = `disc ${val === WHITE ? 'is-white' : 'is-black'}`;

          // 直前に打たれた石であれば、ドット表示用クラスを付与
          if (lastPlacedMove && lastPlacedMove.r === r && lastPlacedMove.c === c) {
            disc.classList.add('last-placed');
          }

          // 各種魔法によって光る演出が指定されている場合は、そのクラスを重ねがけする
          if (specialStones[r][c] === 'moved' || specialStones[r][c] === 'selected') disc.classList.add('moved-stone-effect');
          else if (specialStones[r][c] === 'changed') disc.classList.add('changed-stone-effect');
          else if (specialStones[r][c] === 'swapped') disc.classList.add('swapped-stone-effect');
        }
      } else {
        // 逆に盤面のデータ上で空っぽ(EMPTY)なのに、HTMLでは石が置かれている場合は削除する
        if (dc) cell.removeChild(dc);
      }
    }
  }
}

/**
 * 盤面の特定のマスがクリックされたときの処理です。
 */
function handleCellClick(r, c) {
  if (gameEnded) return; // 終わってるなら無効

  // ターゲティング選択中の場合は別ロジックへ
  if (targetingState) { handleTargetingClick(r, c); return; }

  // CPU操作時など、人間が触ってはいけないタイミングのブロック
  // pvpモード時は currentTurn に関わりなくどちらの番でも 人間のクリックを許可する
  if (isCPUThinking || (opponentType === 'cpu' && currentTurn !== playerColor)) return;

  // オンライン対戦時、自分のターンでなければクリックをブロック
  if (window.isOnlineMode && (currentTurn !== window.myOnlineColor || currentTurn !== playerColor)) return;

  // 今クリックしようとしているマスが、通常でちゃんと「置けるマス(validMoves)」かどうか調べる
  const move = validMoves.find(m => m.r === r && m.c === c);
  if (move) {
    // 夏目アンアンによって特定のマスに置くことを強制されている場合は、弾く（有効手に含まれている場合のみ）
    if (forcedOpponentMove && (forcedOpponentMove.player === undefined || currentTurn === forcedOpponentMove.player)) {
      const hasForcedInValid = validMoves.some(m => m.r === forcedOpponentMove.r && m.c === forcedOpponentMove.c);
      if (hasForcedInValid && (r !== forcedOpponentMove.r || c !== forcedOpponentMove.c)) {
        showModalAlert('夏目アンアン：相手に指定されたマスにしか置けません！'); return;
      }
    }

    // CPU戦でプレイヤーが石を置く直前のスナップショットを記録
    if (opponentType === 'cpu' && !window.isOnlineMode && currentTurn === playerColor) {
      pendingUndoSnapshot = createGameStateSnapshot();
      updateUndoButtonUI();
  updateGalleryButtonUI();
    }

    // オンライン対戦時は着手を相手に送信 (持ち時間の同期情報も含める)
    if (window.isOnlineMode && window.netSendAction) {
      window.netSendAction({ type: 'place', r, c, timeLeft: playerTimeLeft });
    }

    // 有効なら石を置くオセロの基本処理へ
    executeMove(move);
  }
}

// 相手からの着手を盤面に反映するグローバル関数（通知モーダル表示中・自動パス中はキューで順序保証）
function applyRemoteMove(r, c, remoteTimeLeft) {
  if (gameEnded) return;
  if (typeof remoteTimeLeft === 'number') {
    cpuTimeLeft = remoteTimeLeft;
    updateTimerDisplay();
  }
  const move = validMoves.find(m => m.r === r && m.c === c);
  if (move) {
    executeMove(move);
  } else {
    console.warn('processRemoteMove: validMoves に手が見つかりませんでした', { r, c, currentTurn, validMoves });
  }
}

window.processRemoteMove = function(r, c, remoteTimeLeft) {
  if (gameEnded) return;
  remoteActionQueue.push({ kind: 'place', r, c, timeLeft: remoteTimeLeft });
  drainRemoteActionQueue();
};

/**
 * 対象のマスに石を置き、挟んだ敵の石をひっくり返します。
 */
function executeMove(move) {
  // まずUI上に表示されていた「置けるよ！という小さな点（ヒント）」を全て消去する
  document.querySelectorAll('.cell').forEach(cell => cell.classList.remove('valid-move'));
  const { r, c, flips } = move; const moveTurn = currentTurn;

  // 定石履歴の記録 (f5, d6 などの形式)
  const colStr = String.fromCharCode(97 + c);
  const rowStr = (r + 1).toString();
  currentMoveHistory += colStr + rowStr;

  // このアクションをした結果を保存用ステータスに保持
  lastPlacedMove = { r, c, player: moveTurn };

  // メルルの魔法で禁止されていた手ならば、石を無事に置けたので禁止状態を解除する
  if (bannedOpponentMove && currentTurn === bannedOpponentMove.player) {
    bannedOpponentMove = null;
  }

  // ハンナやノアなどで光り続けていたエフェクトは、ここで新しく石が「置かれた」と同時にすべてクリアして消灯する
  specialStones = Array(ROWS).fill().map(() => Array(COLS).fill(null));

  // 指定のマスを自分の色にする
  board[r][c] = moveTurn;

  // 石を置いた時の効果音を再生する
  placeSound.currentTime = 0;
  placeSound.play().catch(err => {
    console.warn("プレイヤーの操作がないため音が再生されませんでした:", err);
  });

  // 挟んだ石を反転するためのアニメーション処理の開始（一旦scaleXを0にして見えなくする）
  flips.forEach(f => {
    board[f.r][f.c] = moveTurn;
    const flippedDisc = document.getElementById(`disc-${f.r}-${f.c}`);
    if (flippedDisc) flippedDisc.style.transform = 'scaleX(0)';
  });

  // ナノカなどによる魔法制限を解除し、次の人のターンへ
  if (currentTurn === playerColor) { if (playerMagicBlocked > 0) playerMagicBlocked--; forcedOpponentMove = null; playerLastActionableMagic = null; }
  else { if (cpuMagicBlocked > 0) cpuMagicBlocked--; forcedOpponentMove = null; }

  window.lastDeletedCardName = null;
  window.lastDisabledCardName = null;
  currentTurn = currentTurn === BLACK ? WHITE : BLACK;
  updateGameState();

  // アニメーションのため、150ミリ秒後に石がくるっと回って相手の色として広がる（scaleX(1)に戻る）
  flips.forEach(f => {
    setTimeout(() => {
      const flippedDisc = document.getElementById(`disc-${f.r}-${f.c}`);
      if (flippedDisc) flippedDisc.style.transform = 'scaleX(1)';
    }, 150);
  });
}

function getCellEl(r, c) { return boardEl.children[r * COLS + c]; }

/**
 * あるプレイヤーにとって、「現在どこになら石を置けるか」を算出してリストで返します。
 */
function getValidMoves(player) {
  const moves = []; const opponent = player === BLACK ? WHITE : BLACK;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (board[r][c] !== EMPTY) continue; // すでに石が置いてある場所には置けない

      const flips = [];
      // 左上〜右下までの全8方向へ飛んでいく
      for (const [dr, dc] of DIRECTIONS) {
        let nr = r + dr; let nc = c + dc; const pFlips = [];
        // 相手の石が続く限り進む
        while (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && board[nr][nc] === opponent) {
          pFlips.push({ r: nr, c: nc }); nr += dr; nc += dc;
        }
        // 相手の石の先に、自分の石があれば、それはその間で全て挟めている証拠
        if (pFlips.length > 0 && nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && board[nr][nc] === player) {
          flips.push(...pFlips);
        }
      }
      // もし1個でも挟めるなら、それは「有効手(置ける場所)」として配列に返す
      if (flips.length > 0) moves.push({ r, c, flips });
    }
  }
  return moves;
}

/**
 * 次のターン開始時に消滅する（turns <= 1）アリサの発火石を EMPTY にした仮想盤面を返します。
 */
function getBoardAfterNextFire() {
  const nextBoard = board.map(row => [...row]);
  fireStates.forEach(f => {
    if (f.turns - 1 <= 0 && nextBoard[f.r][f.c] !== EMPTY) {
      nextBoard[f.r][f.c] = EMPTY;
    }
  });
  return nextBoard;
}

/**
 * 現在の手番プレイヤーの有効手を計算し、メルルの封鎖やアンアンの強制移動などの制約とヒントマーカーを適用します。
 * @param {boolean} showHints - 盤面に配置可能なマスのヒントマーカーを表示するかどうか
 */
function applyTurnMoveConstraints(showHints) {
  document.querySelectorAll('.cell.banned-move').forEach(el => el.classList.remove('banned-move'));
  document.querySelectorAll('.cell.valid-move').forEach(el => el.classList.remove('valid-move'));

  validMoves = getValidMoves(currentTurn);

  // もしメルルに「さっき打ったその場所はだめ！」と言われていて(bannedOpponentMove)
  // かつ他に置ける場所があるなら、その禁止マスの候補を物理的に削る
  if (bannedOpponentMove && currentTurn === bannedOpponentMove.player && validMoves.length > 1) {
    const hasBan = validMoves.find(m => m.r === bannedOpponentMove.r && m.c === bannedOpponentMove.c);
    if (hasBan) {
      validMoves = validMoves.filter(m => m.r !== bannedOpponentMove.r || m.c !== bannedOpponentMove.c);
      const idx = bannedOpponentMove.r * COLS + bannedOpponentMove.c;
      // 打てなくなったことを赤バツ印で分かりやすく視覚化
      if (boardEl.children[idx]) boardEl.children[idx].classList.add('banned-move');
    }
  }

  // アンアンによる強制マスがある場合、有効手に含まれているか確認する（消滅等で置けなくなっていれば強制を解除）
  let isForced = forcedOpponentMove && (forcedOpponentMove.player === undefined || currentTurn === forcedOpponentMove.player);
  if (isForced) {
    const hasForced = validMoves.some(m => m.r === forcedOpponentMove.r && m.c === forcedOpponentMove.c);
    if (!hasForced) {
      forcedOpponentMove = null;
      isForced = false;
    }
  }

  if (showHints) {
    if (isForced) {
      // もしアンアンに強制指定されているなら、そこ以外光らせない
      const idx = forcedOpponentMove.r * COLS + forcedOpponentMove.c;
      if (boardEl.children[idx]) boardEl.children[idx].classList.add('valid-move');
    } else {
      // 全部の候補を光らせる
      validMoves.forEach(move => {
        const idx = move.r * COLS + move.c;
        if (boardEl.children[idx]) boardEl.children[idx].classList.add('valid-move');
      });
    }
  }
}

/**
 * メルルの巻き戻し魔法のために、現在の情報をまるごと配列の最後尾に保存します。（ディープコピー）
 */
function saveHistoryState() {
  magicHistory.push({
    board: JSON.parse(JSON.stringify(board)),
    fireStates: JSON.parse(JSON.stringify(fireStates)),
    specialStones: JSON.parse(JSON.stringify(specialStones)),
    lastAction: lastPlacedMove ? { ...lastPlacedMove } : null,
    moveSequence: currentMoveHistory
  });
}

/**
 * 1手戻る（Undo）用の完全なゲーム状態スナップショットを生成します。
 */
function createGameStateSnapshot() {
  return {
    board: JSON.parse(JSON.stringify(board)),
    playerScores: { ...playerScores },
    currentTurn: currentTurn,
    currentMoveHistory: currentMoveHistory,
    lastPlacedMove: lastPlacedMove ? { ...lastPlacedMove } : null,
    specialStones: JSON.parse(JSON.stringify(specialStones)),
    fireStates: JSON.parse(JSON.stringify(fireStates)),
    bannedOpponentMove: bannedOpponentMove ? { ...bannedOpponentMove } : null,
    playerMagics: JSON.parse(JSON.stringify(playerMagics)),
    cpuMagics: JSON.parse(JSON.stringify(cpuMagics)),
    cpuSpecialDeck: JSON.parse(JSON.stringify(cpuSpecialDeck)),
    playerUsedMagicIds: new Set(playerUsedMagicIds),
    cpuUsedMagicIds: new Set(cpuUsedMagicIds),
    playerMagicBlocked: playerMagicBlocked,
    cpuMagicBlocked: cpuMagicBlocked,
    cpuMagicRevealed: cpuMagicRevealed,
    magicHistory: JSON.parse(JSON.stringify(magicHistory)),
    cpuTimeLeft: cpuTimeLeft,
    playerTimeLeft: playerTimeLeft
  };
}

/**
 * 「1手戻る」ボタンの活性・非活性および表示・非表示を最新状態に同期します。
 */
function updateUndoButtonUI() {
  if (!undoBtn) return;
  // CPU戦時のみ表示
  const isCpuMode = (opponentType === 'cpu' && !window.isOnlineMode);
  if (!isCpuMode || gameEnded) {
    undoBtn.style.display = 'none';
    return;
  }
  undoBtn.style.display = 'block';

  // 活性判定：
  // 1. undoSnapshot が存在する（戻れる直前の手がある）
  // 2. 現在プレイヤーの手番である（currentTurn === playerColor）
  // 3. CPUが思考中ではない（!isCPUThinking）
  // 4. ゲームが終了していない（!gameEnded）
  // 5. 魔法のターゲティング中ではない（!targetingState）
  const canUndo = (undoSnapshot !== null && currentTurn === playerColor && !isCPUThinking && !gameEnded && !targetingState);
  undoBtn.disabled = !canUndo;
}

function updateGalleryButtonUI() {
  if (!galleryBtn) return;
  galleryBtn.style.display = (!gameEnded && isManosabaMode) ? 'block' : 'none';
}

/**
 * CPU戦において直前の1手を巻き戻します（最大1手まで、連続使用不可）。
 */
function undoMove() {
  if (!undoSnapshot || isCPUThinking || gameEnded || opponentType !== 'cpu' || window.isOnlineMode) return;
  if (currentTurn !== playerColor) return;

  const snapshot = undoSnapshot;
  // 連続使用不可のため即座にクリア
  undoSnapshot = null;
  pendingUndoSnapshot = null;

  // 保存状態の完全復元
  board = JSON.parse(JSON.stringify(snapshot.board));
  playerScores = { ...snapshot.playerScores };
  currentTurn = snapshot.currentTurn;
  currentMoveHistory = snapshot.currentMoveHistory;
  lastPlacedMove = snapshot.lastPlacedMove ? { ...snapshot.lastPlacedMove } : null;
  specialStones = JSON.parse(JSON.stringify(snapshot.specialStones));
  fireStates = JSON.parse(JSON.stringify(snapshot.fireStates));
  bannedOpponentMove = snapshot.bannedOpponentMove ? { ...snapshot.bannedOpponentMove } : null;
  playerMagics = JSON.parse(JSON.stringify(snapshot.playerMagics));
  cpuMagics = JSON.parse(JSON.stringify(snapshot.cpuMagics));
  cpuSpecialDeck = JSON.parse(JSON.stringify(snapshot.cpuSpecialDeck));
  playerUsedMagicIds = new Set(snapshot.playerUsedMagicIds);
  cpuUsedMagicIds = new Set(snapshot.cpuUsedMagicIds);
  playerMagicBlocked = snapshot.playerMagicBlocked;
  cpuMagicBlocked = snapshot.cpuMagicBlocked;
  cpuMagicRevealed = snapshot.cpuMagicRevealed;
  magicHistory = JSON.parse(JSON.stringify(snapshot.magicHistory));
  cpuTimeLeft = snapshot.cpuTimeLeft;
  playerTimeLeft = snapshot.playerTimeLeft;

  targetingState = null;
  targetingCache = null;
  activeMagicIndex = null;
  activeMagicIsCpuDeck = false;
  isCPUThinking = false;

  // 盤面とUIの再描画
  updateBoardDOM();
  document.querySelectorAll('.disc').forEach(d => d.style.transform = '');
  renderMagics();
  updateTurnUI();
  updateTimerDisplay();

  playerScoreEl.textContent = playerScores[playerColor];
  cpuScoreEl.textContent = playerScores[cpuColor];

  // 有効手の再計算と表示
  applyTurnMoveConstraints(true);

  // ボタンを非活性化
  updateUndoButtonUI();
  updateGalleryButtonUI();
}

/**
 * 毎ターンの始まりなど節目に実行され、勝敗の判定やターンの準備を行います。
 */
function updateGameState() {
  if (gameEnded) return;

  // CPU戦でプレイヤーの番に戻ってきた場合、保留中のスナップショットを有効化
  if (opponentType === 'cpu' && !window.isOnlineMode && currentTurn === playerColor) {
    if (pendingUndoSnapshot) {
      undoSnapshot = pendingUndoSnapshot;
      pendingUndoSnapshot = null;
    }
  }

  // アリサの発火で燃えた部分の残りターンをマイナス1。もう0になったらそこにある石は消滅(EMPTY)する
  fireStates.forEach(f => f.turns--);
  fireStates.forEach(f => { if (f.turns <= 0 && board[f.r][f.c] !== EMPTY) { board[f.r][f.c] = EMPTY; } });
  fireStates = fireStates.filter(f => f.turns > 0); // ターンが残っているものだけ残す

  // 今の状態を保存し、DOMへ反映させる
  saveHistoryState();
  updateBoardDOM();
  renderMagics();
  updateTimerDisplay();

  // 黒と白それぞれの正確な石の数をカウントし、ヘッダーに表示する
  let blackCount = 0, whiteCount = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (board[r][c] === BLACK) blackCount++; if (board[r][c] === WHITE) whiteCount++;
    }
  }
  playerScores[BLACK] = blackCount; playerScores[WHITE] = whiteCount;
  playerScoreEl.textContent = playerScores[playerColor]; cpuScoreEl.textContent = playerScores[cpuColor];

  // 黒白どちらかが0になったか、盤面すべてのマスが埋まったら「ゲーム終了」
  if (blackCount + whiteCount === ROWS * COLS || blackCount === 0 || whiteCount === 0) { endGame(); return; }

  // 次の人(currentTurn)の有効手計算と魔法制約(メルル・アンアン)・ヒントマーカーの適用
  const showHints = currentTurn === playerColor || (opponentType === 'pvp' && !window.isOnlineMode);
  applyTurnMoveConstraints(showHints);

  // ヘッダーの点灯(UI)を切り替える
  updateTurnUI();
  updateUndoButtonUI();
  updateGalleryButtonUI();

  // もしこのターン置ける場所がどこにもなかったら「パス」となる
  if (validMoves.length === 0) {
    const op = currentTurn === BLACK ? WHITE : BLACK;
    if (getValidMoves(op).length === 0) {
      // もし「相手も」置ける場所がないなら身動きが取れないのでゲーム終了
      endGame();
    } else {
      // 相手だけが置けるなら一方的な「パス」表示ダイアログを出す
      showPassMessage(currentTurn);
      isCPUThinking = true;
      updateUndoButtonUI();
      updateGalleryButtonUI();
      if (autoPassTimerId) {
        clearTimeout(autoPassTimerId);
        autoPassTimerId = null;
      }
      autoPassTimerId = setTimeout(() => {
        autoPassTimerId = null;
        if (gameEnded) return;
        if (currentTurn === playerColor) { if (playerMagicBlocked > 0) playerMagicBlocked--; } else { if (cpuMagicBlocked > 0) cpuMagicBlocked--; }
        forcedOpponentMove = null;
        currentTurn = op; // 相手に回す
        isCPUThinking = false;
        updateGameState();
        drainRemoteActionQueue();
      }, 2000);
    }
    return;
  }

  // もしCPU対戦モードで且つCPUのターンなら、少しの間を開けて思考を開始させる
  if (opponentType === 'cpu' && currentTurn === cpuColor && !isCPUThinking) {
    isCPUThinking = true;
    updateUndoButtonUI();
  updateGalleryButtonUI();
    setTimeout(makeCPUMove, 800 + Math.random() * 700);
  }
}

function updateTurnUI() {
  if (window.isOnlineMode) {
    if (currentTurn === window.myOnlineColor) {
      turnIndicator.textContent = "あなたの番";
      turnIndicator.className = "turn-indicator";
      playerScoreCard.classList.remove('inactive');
      cpuScoreCard.classList.add('inactive');
    } else {
      turnIndicator.textContent = "相手の番";
      turnIndicator.className = "turn-indicator cpu-turn";
      playerScoreCard.classList.add('inactive');
      cpuScoreCard.classList.remove('inactive');
    }
    return;
  }

  if (currentTurn === playerColor) {
    turnIndicator.textContent = opponentType === 'pvp' ? "プレイヤー1の番" : "あなたの番";
    turnIndicator.className = "turn-indicator";
    playerScoreCard.classList.remove('inactive');
    cpuScoreCard.classList.add('inactive');
  } else {
    turnIndicator.textContent = opponentType === 'pvp' ? "プレイヤー2の番" : `${getCpuName()} の番`;
    turnIndicator.className = "turn-indicator cpu-turn";
    playerScoreCard.classList.add('inactive');
    cpuScoreCard.classList.remove('inactive');
  }
}

// ランダムに盤上の自分の石を探して返す（CPUの魔法などで使用）
function getRandomStone(col) { const st = []; for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (board[r][c] === col) st.push({ r, c }); return st.length ? st[Math.floor(Math.random() * st.length)] : null; }
function getRandomEmpty() { const em = []; for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (board[r][c] === EMPTY) em.push({ r, c }); return em.length ? em[Math.floor(Math.random() * em.length)] : null; }

// ==========================================
// 9. CPU（敵）のロジック
// ==========================================
/**
 * CPUが戦略を決定し、石を置くか魔法を使うかを決めます。
 */
function makeCPUMove() {
  if (gameEnded) return;
  // 魔法を使うか（確率25%で魔法使用）
  const turnsTaken = currentMoveHistory.length / 2;
  const isEarlyGame = turnsTaken < 4; // CPUの1,2手目(全体で4手目未満)は魔法を使わない

  const isMargo = isSpecialMode && opponentType === 'cpu' && getCpuName() === '宝生マーゴ';

  // 1. 宝生マーゴの真似（カウンター）ロジック
  if (isMargo && playerLastActionableMagic && cpuMagicBlocked <= 0) {
    const p = playerLastActionableMagic;
    const counterIndex = cpuMagics.findIndex(m => !m.used && m.spell.id === p.id);
    const isBoardValidForCounter =
      (p.id === 4 && board[p.r][p.c] !== EMPTY) ||
      (p.id === 6 && board[p.r1][p.c1] !== EMPTY && board[p.r2][p.c2] !== EMPTY) ||
      (p.id === 11 && board[p.r2][p.c2] !== EMPTY && board[p.r1][p.c1] === EMPTY);

    if (counterIndex !== -1 && isBoardValidForCounter) {
      // 真似を実行（魔法発動としてターンを消費する）
      const magicName = cpuMagics[counterIndex].spell.name;
      const modal = document.getElementById('cpu-magic-modal');
      const msgEl = document.getElementById('cpu-magic-message');
      const btnClose = document.getElementById('btn-close-cpu-magic');

      msgEl.innerHTML = getRemoteMagicMessageHtml(getCpuName(), p.id, magicName);
      modal.style.display = 'flex';

      const closeHandler = () => {
        modal.style.display = 'none';
        btnClose.removeEventListener('click', closeHandler);

        isCPUThinking = false;
        commitMagic(counterIndex, true, () => {
          if (p.id === 6) { // 佐伯ミリア
            const temp = board[p.r1][p.c1];
            board[p.r1][p.c1] = board[p.r2][p.c2];
            board[p.r2][p.c2] = temp;
            specialStones[p.r1][p.c1] = 'swapped';
            specialStones[p.r2][p.c2] = 'swapped';
          } else if (p.id === 4) { // 城ケ崎ノア
            board[p.r][p.c] = p.originalColor;
            specialStones[p.r][p.c] = 'changed';
          } else if (p.id === 11) { // 遠野ハンナ
            board[p.r1][p.c1] = p.col;
            board[p.r2][p.c2] = EMPTY;
            specialStones[p.r1][p.c1] = 'moved';
            specialStones[p.r2][p.c2] = 'moved-from';
          }
          playerLastActionableMagic = null;
        });
        updateUndoButtonUI();
        updateGalleryButtonUI();
      };
      btnClose.addEventListener('click', closeHandler);
      return;
    }
  }

  // パーフェクト負け防止・連続使用防止
  let pStones = 0;
  let cStones = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (board[r][c] === playerColor) pStones++;
      if (board[r][c] === cpuColor) cStones++;
    }
  }
  
  if (typeof window.cpuLastMagicTurn === 'undefined') window.cpuLastMagicTurn = -10;
  const currentTurnNum = currentMoveHistory.length / 2;
  const isConsecutive = (currentTurnNum - window.cpuLastMagicTurn) <= 1;

  if (cStones <= 2 || isConsecutive) {
    makeCPUMovePlacement();
    return;
  }
  // 2. 特殊モード：シェリーの魔法制御（序盤・中盤・終盤に1回ずつ）
  const isSherryHanna = isSpecialMode && opponentType === 'cpu' && getCpuName() === 'シェリー&ハンナ';
  if (isSherryHanna && cpuMagicBlocked <= 0) {
      const totalMoves = currentMoveHistory.length;
      const sherryCards = cpuMagics.map((m, i) => ({ ...m, i })).filter(m => !m.used && m.spell.id === 10);
      let shouldUseSherry = false;
      if (sherryCards.length === 3 && totalMoves >= 8) shouldUseSherry = true;
      else if (sherryCards.length === 2 && totalMoves >= 26) shouldUseSherry = true;
      else if (sherryCards.length === 1 && totalMoves >= 46) shouldUseSherry = true;

      if (shouldUseSherry) {
          const magic = sherryCards[Math.floor(Math.random() * sherryCards.length)];
          if (executeCpuMagic(magic.spell, magic.i)) { window.cpuLastMagicTurn = currentTurnNum; return; }
      }
  }

  // 3. 通常の魔法使用
  if (isManosabaMode && cpuMagicBlocked <= 0 && !isEarlyGame && Math.random() < 0.25) {
    const avail = cpuMagics.map((m, i) => ({ ...m, i })).filter(m => {
      if (m.used) return false;
      const checkId = getMagicTrueId(m.spell);
      if (isSpecialMode) {
        if (isMargo && [4, 6, 11].includes(m.spell.id)) return false; 
        if (isSherryHanna && m.spell.id === 10) return false; // シェリーの魔法は除外
        return true;
      }
      return !cpuUsedMagicIds.has(checkId);
    });
    if (avail.length > 0) {
      const magic = avail[Math.floor(Math.random() * avail.length)];
      if (executeCpuMagic(magic.spell, magic.i)) { window.cpuLastMagicTurn = currentTurnNum; return; }
    }
  }
  // 魔法を使わない、あるいは失敗した場合は石を置く
  makeCPUMovePlacement();
}

// --- AI（Lv3）用 純粋シミュレーション関数 ---
function getValidMovesForBoard(b, player) {
  const moves = []; const opponent = player === BLACK ? WHITE : BLACK;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (b[r][c] !== EMPTY) continue;
      const flips = [];
      for (const [dr, dc] of DIRECTIONS) {
        let nr = r + dr; let nc = c + dc; const pFlips = [];
        while (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && b[nr][nc] === opponent) {
          pFlips.push({ r: nr, c: nc }); nr += dr; nc += dc;
        }
        if (pFlips.length > 0 && nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && b[nr][nc] === player) {
          flips.push(...pFlips);
        }
      }
      // 評価値と一緒に保存する (Move Ordering用)
      if (flips.length > 0) moves.push({ r, c, flips, weight: BOARD_WEIGHTS[r][c] + flips.length });
    }
  }
  // Move Ordering: 評価が高い順に並べ替えることでアルファベータ枝刈りを大幅に効率化
  moves.sort((a, b) => b.weight - a.weight);
  return moves;
}

function simulateMove(b, move, player) {
  const newBoard = b.map(row => [...row]);
  newBoard[move.r][move.c] = player;
  move.flips.forEach(f => newBoard[f.r][f.c] = player);
  return newBoard;
}

const BOARD_WEIGHTS = [
  [120, -20, 20, 5, 5, 20, -20, 120],
  [-20, -40, -5, -5, -5, -5, -40, -20],
  [20, -5, 15, 3, 3, 15, -5, 20],
  [5, -5, 3, 3, 3, 3, -5, 5],
  [5, -5, 3, 3, 3, 3, -5, 5],
  [20, -5, 15, 3, 3, 15, -5, 20],
  [-20, -40, -5, -5, -5, -5, -40, -20],
  [120, -20, 20, 5, 5, 20, -20, 120]
];

function getEmptySquares(b) {
  let count = 0;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (b[r][c] === EMPTY) count++;
  }
  return count;
}

function evaluateBoard(b, player, isEndgame = false) {
  let score = 0;
  const opponent = player === BLACK ? WHITE : BLACK;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      // 終盤(完全読みモード)は、評価値ではなく純粋な石の枚数差で判断する
      if (b[r][c] === player) score += isEndgame ? 1 : BOARD_WEIGHTS[r][c];
      else if (b[r][c] === opponent) score -= isEndgame ? 1 : BOARD_WEIGHTS[r][c];
    }
  }
  return score;
}

function minimax(b, depth, alpha, beta, isMaximizing, player, opponent, isEndgame = false) {
  if (depth === 0) return evaluateBoard(b, player, isEndgame);

  const currentTurn = isMaximizing ? player : opponent;
  const moves = getValidMovesForBoard(b, currentTurn);

  if (moves.length === 0) {
    const opMoves = getValidMovesForBoard(b, isMaximizing ? opponent : player);
    if (opMoves.length === 0) {
      let pScore = 0, oScore = 0;
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        if (b[r][c] === player) pScore++;
        else if (b[r][c] === opponent) oScore++;
      }
      return (pScore - oScore) * 10000; // 確定勝ちは特大スコア
    }
    return minimax(b, depth - 1, alpha, beta, !isMaximizing, player, opponent, isEndgame);
  }

  if (isMaximizing) {
    let maxEval = -Infinity;
    for (const move of moves) {
      const nb = simulateMove(b, move, currentTurn);
      const ev = minimax(nb, depth - 1, alpha, beta, false, player, opponent, isEndgame);
      maxEval = Math.max(maxEval, ev);
      alpha = Math.max(alpha, ev);
      if (beta <= alpha) break;
    }
    return maxEval;
  } else {
    let minEval = Infinity;
    for (const move of moves) {
      const nb = simulateMove(b, move, currentTurn);
      const ev = minimax(nb, depth - 1, alpha, beta, true, player, opponent, isEndgame);
      minEval = Math.min(minEval, ev);
      beta = Math.min(beta, ev);
      if (beta <= alpha) break;
    }
    return minEval;
  }
}

function getBookMove() {
  const matchingBooks = OPENING_BOOK.filter(book => book.startsWith(currentMoveHistory));
  if (matchingBooks.length > 0) {
    const book = matchingBooks[Math.floor(Math.random() * matchingBooks.length)];
    if (currentMoveHistory.length < book.length) {
      const nextMoveStr = book.substring(currentMoveHistory.length, currentMoveHistory.length + 2);
      const c = nextMoveStr.charCodeAt(0) - 97;
      const r = parseInt(nextMoveStr[1], 10) - 1;
      const validMove = validMoves.find(m => m.r === r && m.c === c);
      if (validMove) return validMove;
    }
  }
  return null;
}

/**
 * CPUが石を置く場所を決めるロジック
 */
function makeCPUMovePlacement() {
  if (validMoves.length === 0) return;

  let bestMove = validMoves[0];
  if (forcedOpponentMove && (forcedOpponentMove.player === undefined || currentTurn === forcedOpponentMove.player)) {
    // アンアンにより指定されていた場合は問答無用でそこへ置く
    const forceTarget = validMoves.find(m => m.r === forcedOpponentMove.r && m.c === forcedOpponentMove.c);
    if (forceTarget) bestMove = forceTarget;
  } else {
    let diff = cpuDifficulty;

    if (diff === 15 || diff === 16) {
      if (typeof window.Module !== 'undefined' && window.Module._ai_js && !ai_initializing) {
        let res = new Int32Array(64).fill(-1);
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            if (board[r][c] === BLACK) res[r * COLS + c] = 0;
            else if (board[r][c] === WHITE) res[r * COLS + c] = 1;
          }
        }
        let pointer = window.Module._malloc(64 * 4);
        window.Module.HEAP32.set(res, pointer / 4);
        let ai_player = cpuColor === BLACK ? 0 : 1;

        if (diff === 16) {
          // 二階堂ヒロ(裏): 20手目までは定石を優先、以降（または定石外）は妥協なしの最善手（Lv15）のみを打つ
          let bookMove = null;
          if ((currentMoveHistory.length / 2) < 20) {
            bookMove = getBookMove();
          }

          if (bookMove) {
            bestMove = bookMove;
          } else {
            let val = window.Module._ai_js(pointer, 15, ai_player);
            let y = Math.floor(val / 1000 / COLS);
            let x = Math.floor((val - y * 1000 * COLS) / 1000);
            let found = validMoves.find(m => m.r === y && m.c === x);
            if (found) {
              bestMove = found;
            } else {
              console.error("WASM returned invalid move", y, x, "Fallback to Lv7");
              diff = 7;
            }
          }
          window.Module._free(pointer);
        } else {
          // Lv15
        }
      } else {
        console.warn("WASM AI not loaded yet. Fallback to Lv7 logic.");
        diff = 7;
      }
    }

    if (diff === 15 || diff === 16) {
      // bestMove is already set by WASM logic above
    } else if (diff === 1) {
      // Lv1: 完全ランダム
      bestMove = validMoves[Math.floor(Math.random() * validMoves.length)];
    } else if (diff === 2) {
      // Lv2: 単純にひっくり返せる枚数が最も多い手を優先 (欲張り)
      let maxFlips = -1;
      validMoves.forEach(move => {
        if (move.flips.length > maxFlips) { maxFlips = move.flips.length; bestMove = move; }
        else if (move.flips.length === maxFlips && Math.random() > 0.5) { bestMove = move; }
      });
    } else if (diff >= 4) {
      const emptySq = getEmptySquares(board);
      let depth = 3; // Lv4
      let isEndgame = false;
      let bookMove = null;

      if (diff === 5) depth = 5; // Lv5
      if (diff >= 6) { // Lv6, Lv7
        if (diff === 7) {
          bookMove = getBookMove();
        }

        if (emptySq <= 12) {
          depth = emptySq; // 残り12マス以下なら最後まで完全読み切り（エンドゲームソルバー）
          isEndgame = true;
        } else {
          depth = 7; // ブラウザがフリーズしない実用的な限界深度（7手先）
        }
      }

      if (bookMove) {
        bestMove = bookMove;
      } else {
        let maxScore = -Infinity;

        // ルートノードのMove Ordering
        const orderedMoves = [...validMoves].map(m => ({ ...m, weight: BOARD_WEIGHTS[m.r][m.c] + m.flips.length })).sort((a, b) => b.weight - a.weight);

        orderedMoves.forEach(move => {
          const nb = simulateMove(board, move, cpuColor);
          const score = minimax(nb, depth, -Infinity, Infinity, false, cpuColor, playerColor, isEndgame);
          const adjustedScore = score + (Math.random() * 0.1);
          if (adjustedScore > maxScore) { maxScore = adjustedScore; bestMove = move; }
        });
      }
    } else {
      // Lv3 (デフォルト): 従来の固定評価値アルゴリズム
      let maxScore = -Infinity;
      validMoves.forEach(move => {
        const score = BOARD_WEIGHTS[move.r][move.c] + (move.flips.length * 2) + (Math.random() * 5);
        if (score > maxScore) { maxScore = score; bestMove = move; }
      });
    }
  }
  isCPUThinking = false;
  executeMove(bestMove);
  updateUndoButtonUI();
  updateGalleryButtonUI();
}

/**
 * 相手が魔法を使用した際に表示するモーダルメッセージHTMLを生成します。
 */
function getRemoteMagicMessageHtml(casterName, spellId, spellName, extraData = {}) {
  const effectiveSpellId = extraData.yukiChosenSpellId || spellId;
  const line1 = extraData.yukiChosenSpellName
    ? `${casterName} は<strong>月代ユキ（■■）</strong>を使用し、<strong>${extraData.yukiChosenSpellName}</strong>を発動しました！`
    : `${casterName} は魔法「<strong>${spellName}</strong>」を使用しました！`;
  let line2 = "";
  let extraBadge = "";

  switch (effectiveSpellId) {
    case 1: // 桜羽エマ（魔女殺し）
      line2 = "手札の魔法カードが1枚、物理的に打ち消されました。";
      if (extraData.deletedCardName) {
        extraBadge = `<br><span style="display:inline-block; margin-top:8px; font-size:1.05rem; color:#f87171;">消されたカード：【<strong style="color:#f87171; font-weight:bold;">${extraData.deletedCardName}</strong>】</span>`;
      }
      break;
    case 2: // 二階堂ヒロ（死に戻り）
      line2 = "お互いの手札の魔法を引き直します。";
      break;
    case 3: // 夏目アンアン（洗脳）
      line2 = "次に石を置くマスを指定されました。";
      break;
    case 4: // 城ケ崎ノア（液体操作）
      line2 = "指定された石の色が書き換わりました。";
      break;
    case 5: // 蓮見レイア（視線誘導）
      line2 = "手札の魔法が1枚、使用不可にされました。";
      if (extraData.disabledCardName) {
        extraBadge = `<br><span style="display:inline-block; margin-top:8px; font-size:1.05rem; color:#f87171;">使用不可になったカード：【<strong style="color:#f87171; font-weight:bold;">${extraData.disabledCardName}</strong>】</span>`;
      }
      break;
    case 6: // 佐伯ミリア（入れ替わり）
      line2 = "指定された2つの石の場所が入れ替わりました。";
      break;
    case 7: // 宝生マーゴ（モノマネ）
      line2 = "未使用の魔法を1つコピーされました。";
      if (extraData.copiedCardName) {
        extraBadge = `<br><span style="display:inline-block; margin-top:8px; font-size:1.05rem; color:#38bdf8;">コピーされたカード：【<strong style="color:#38bdf8; font-weight:bold;">${extraData.copiedCardName}</strong>】</span>`;
      }
      break;
    case 8: // 黒部ナノカ（幻視）
      line2 = "3ターンの間、魔法が使用できなくなりました。";
      break;
    case 9: // 紫藤アリサ（発火）
      line2 = "指定された石が発火しました。3ターン後に消滅します。";
      break;
    case 10: // 橘シェリー（怪力）
      line2 = "すべての石の数を維持したまま、ランダムなマスに置き直されました。";
      break;
    case 11: // 遠野ハンナ（浮遊）
      line2 = "指定された石が別のマスへ移動しました。";
      break;
    case 12: // 沢渡ココ（千里眼）
      line2 = "手札の魔法がすべて公開されました。";
      break;
    case 13: // 氷上メルル（治療）
      if (extraData.merleRevertedStone) {
        line2 = "盤面が1ターン前に戻され、直前のマスが封鎖されました。";
      } else {
        line2 = "直前の魔法効果が1手前に巻き戻されました。";
      }
      break;
    default:
      break;
  }

  let html = line1;
  if (line2) {
    html += `<br><span style="display:inline-block; margin-top:8px; font-size:0.95rem; color:#cbd5e1;">${line2}</span>`;
  }
  if (extraBadge) {
    html += extraBadge;
  }
  return html;
}

/**
 * CPUが選ばれた「魔法」を使用し、盤面にランダムに効果を適用させます。
 * (プレイヤーと違って画面のクリックを待つ必要がないので、自動で処理を追えます)
 */
function executeCpuMagic(spell, index) {
  let activeSpell = spell;
  let yukiChosenId = null;
  let yukiChosenName = null;
  if (spell.id === 14) {
    const candidates = ALL_MAGICS.filter(m => m.id >= 1 && m.id <= 13 && m.id !== 7 && m.id !== 12)
      .sort(() => Math.random() - 0.5);
    const chosen = candidates.find(m => {
      if (getMagicUnusableReason(m, true)) return false;
      if (m.id === 13 && magicHistory.length < 2) return false;
      if ((m.id === 1 || m.id === 5) && !playerMagics.some(pm => !pm.used && !playerUsedMagicIds.has(getMagicTrueId(pm.spell)))) return false;
      if (m.id === 9) {
        let hasUnfired = false;
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (board[r][c] !== EMPTY && !fireStates.find(f => f.r === r && f.c === c)) hasUnfired = true;
        if (!hasUnfired) return false;
      }
      return true;
    });
    if (!chosen) return false;
    activeSpell = chosen;
    yukiChosenId = chosen.id;
    yukiChosenName = getSpellShortName(chosen.id);
    window.cpuYukiChosenSpell = chosen;
  }

  let ok = true;
  let cb = null;
  switch (activeSpell.id) {
    case 1: {
      const u = playerMagics.map((m, i) => ({ i, id: (getMagicTrueId(m.spell)), used: m.used })).filter(m => !m.used && !playerUsedMagicIds.has(m.id));
      if (u.length > 0) {
        const chosen = u[Math.floor(Math.random() * u.length)];
        const targetCard = playerMagics[chosen.i];
        window.cpuDeletedCardName = targetCard && targetCard.spell ? targetCard.spell.name : "魔法";
        cb = () => { playerMagics.splice(chosen.i, 1); };
      } else { ok = false; }
      break;
    }
    case 2: cb = () => {
      playerMagics = drawMagics(playerMagics.length, playerUsedMagicIds, false);
      if (isSpecialMode && opponentType === 'cpu') {
        cpuMagics = cpuSpecialDeck.splice(0, cpuMagics.length);
      } else {
        cpuMagics = drawMagics(cpuMagics.length, cpuUsedMagicIds);
      }
      isCPUThinking = true;
      returnMagicsToDeckAnimation(() => {
        distributeMagicsAnimation(() => {
          isCPUThinking = false;
          renderMagics('all');
          updateBoardDOM();
          margoMassCopy(() => {
              endMagicTurn();
            });
        });
      });
      return 'async'; // commitMagic側で同期実行をキャンセルするフラグ
    }; break;
    case 3: {
      const pm = getValidMovesForBoard(getBoardAfterNextFire(), playerColor);
      if (pm.length > 0) {
        const chosenMove = pm[Math.floor(Math.random() * pm.length)];
        cb = () => { forcedOpponentMove = { r: chosenMove.r, c: chosenMove.c, player: playerColor }; };
      } else { ok = false; }
      break;
    }
    case 4: { const s = getRandomStone(playerColor) || getRandomStone(cpuColor); if (s) { cb = () => { board[s.r][s.c] = Math.random() < 0.5 ? BLACK : WHITE; specialStones[s.r][s.c] = 'changed'; }; } else { ok = false; } break; }
    case 5: {
      const u = playerMagics.filter(m => {
        if (m.used) return false;
        const trueId = getMagicTrueId(m.spell);
        return !playerUsedMagicIds.has(trueId);
      });
      if (u.length > 0) {
        const chosenCard = u[Math.floor(Math.random() * u.length)];
        window.cpuDisabledCardName = chosenCard && chosenCard.spell ? chosenCard.spell.name : "魔法";
        cb = () => {
          chosenCard.used = true;
          const disabledTrueId = getMagicTrueId(chosenCard.spell);
          playerUsedMagicIds.add(disabledTrueId);
        };
      } else { ok = false; }
      break;
    }
    case 6: { const ms = getRandomStone(cpuColor); const os = getRandomStone(playerColor); if (ms && os) { cb = () => { board[ms.r][ms.c] = playerColor; board[os.r][os.c] = cpuColor; specialStones[ms.r][ms.c] = 'swapped'; specialStones[os.r][os.c] = 'swapped'; }; } else { ok = false; } break; }
    case 7: {
      const u = playerMagics.filter(m => {
        if (m.used) return false;
        const trueId = getMagicTrueId(m.spell);
        return !playerUsedMagicIds.has(trueId);
      });
      if (u.length > 0) {
        const chosenCard = u[Math.floor(Math.random() * u.length)];
        const cp = chosenCard.spell;
        window.cpuCopiedCardName = cp ? cp.name : "魔法";
        cb = () => {
          const baseName = stripCopyPrefix(cp.name);
          const curSpell = cpuMagics[index] && cpuMagics[index].spell;
          const isYukiOrigin = curSpell && (curSpell.name.startsWith('月代ユキ→') || (curSpell.id === 14 && !curSpell.name.startsWith('宝生マーゴ→')));
          const prefix = isYukiOrigin ? '月代ユキ→' : '宝生マーゴ→';
          cpuMagics[index].spell = { ...cp, name: `${prefix}${baseName}` };
        };
      } else { ok = false; }
      break;
    }
    case 8: cb = () => { playerMagicBlocked = 3; }; break;
    case 9: {
      const st = [];
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          if (board[r][c] !== EMPTY && !fireStates.find(f => f.r === r && f.c === c)) st.push({ r, c });
        }
      }
      const s = st.length ? st[Math.floor(Math.random() * st.length)] : null;
      if (s) { cb = () => { applyFire(s.r, s.c); }; } else { ok = false; }
      break;
    }
    case 10: { cb = () => { specialStones = Array(ROWS).fill().map(() => Array(COLS).fill(null)); let bs = 0, ws = 0; const co = []; for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { if (board[r][c] === BLACK) bs++; if (board[r][c] === WHITE) ws++; if (board[r][c] !== EMPTY) co.push({ r, c }); } co.sort(() => Math.random() - 0.5); co.forEach((p, i) => board[p.r][p.c] = i < bs ? BLACK : WHITE); }; break; }
    case 11: { const s = getRandomStone(cpuColor) || getRandomStone(playerColor); const e = getRandomEmpty(); if (s && e) { cb = () => { board[e.r][e.c] = board[s.r][s.c]; board[s.r][s.c] = EMPTY; specialStones[e.r][e.c] = 'moved'; specialStones[s.r][s.c] = 'moved-from'; }; } else { ok = false; } break; }
    case 12: cb = () => { }; break; // ココ：プレイヤー側のカードを見てもCPUには関係ないので何もしない
    case 13: {
      if (magicHistory.length >= 2) {
        const stateBeforeMyTurn = magicHistory[magicHistory.length - 1];
        const opAction = stateBeforeMyTurn ? stateBeforeMyTurn.lastAction : null;
        window.cpuMerleRevertedStone = !!(opAction && opAction.r !== undefined);
        cb = () => {
          const st = magicHistory.pop();
          const act = st.lastAction;
          const dest = magicHistory.pop();
          board = JSON.parse(JSON.stringify(dest.board));
          fireStates = JSON.parse(JSON.stringify(dest.fireStates));
          specialStones = JSON.parse(JSON.stringify(dest.specialStones));
          lastPlacedMove = dest.lastAction;
          currentMoveHistory = dest.moveSequence || "";
          if (act && act.r !== undefined) {
            bannedOpponentMove = { r: act.r, c: act.c, player: act.player };
          }
        };
      } else { ok = false; }
      break;
    }
  }

  if (ok && cb) {
    // 相手が魔法を使用したときのメッセージをモーダルで表示する
    const modal = document.getElementById('cpu-magic-modal');
    const msgEl = document.getElementById('cpu-magic-message');
    const btnClose = document.getElementById('btn-close-cpu-magic');

    const isOpponentHandVisible = (opponentType === 'pvp' && !window.isOnlineMode) || cpuMagicRevealed;
    msgEl.innerHTML = getRemoteMagicMessageHtml(getCpuName(), spell.id, spell.name, {
      deletedCardName: window.cpuDeletedCardName,
      disabledCardName: window.cpuDisabledCardName,
      copiedCardName: isOpponentHandVisible ? window.cpuCopiedCardName : null,
      merleRevertedStone: window.cpuMerleRevertedStone,
      yukiChosenSpellId: yukiChosenId,
      yukiChosenSpellName: yukiChosenName
    });
    window.cpuDeletedCardName = null;
    window.cpuDisabledCardName = null;
    window.cpuCopiedCardName = null;
    window.cpuMerleRevertedStone = null;
    modal.style.display = 'flex';

    // 一度だけクリックイベントをリッスンするための関数
    const closeHandler = () => {
      modal.style.display = 'none';
      btnClose.removeEventListener('click', closeHandler);
      isCPUThinking = false;
      commitMagic(index, true, cb, activeSpell.id === 7);
      updateUndoButtonUI();
  updateGalleryButtonUI();
    };
    btnClose.addEventListener('click', closeHandler);

    return true;
  }
  window.cpuYukiChosenSpell = null;
  return false;
}

// ==========================================
// 10. 全般的なUI関連の表示とゲーム終了
// ==========================================
function showPassMessage(passedPlayer) {
  passModal.style.animation = 'fadeIn 0.3s ease'; passModal.style.display = 'flex';
  setTimeout(() => {
    passModal.style.animation = 'fadeOut 0.3s ease forwards';
    setTimeout(() => { passModal.style.display = 'none'; passModal.style.animation = 'fadeIn 0.3s ease'; }, 300);
  }, 1500);
}

function surrenderGame() {
  if (gameEnded) return;
  gameEnded = true; isCPUThinking = false; resetOnlineAsyncState(); surrenderBtn.style.display = 'none';
  if (undoBtn) undoBtn.style.display = 'none';
  if (galleryBtn) galleryBtn.style.display = 'none';
  if (onlineGameTimer) { clearInterval(onlineGameTimer); onlineGameTimer = null; }
  finalPlayerScore.textContent = playerScores[playerColor]; finalCpuScore.textContent = playerScores[cpuColor];
  const fpLabel = document.getElementById('final-player-label');
  const fcLabel = document.getElementById('final-cpu-label');
  if (fpLabel && fcLabel) {
    if (window.isOnlineMode) {
      fpLabel.textContent = window.formatDisplayName ? window.formatDisplayName(window.localPlayerName) : "あなた";
      fcLabel.textContent = window.formatDisplayName ? window.formatDisplayName(window.remotePlayerName) : "相手";
    } else {
      fpLabel.textContent = opponentType === 'pvp' ? "プレイヤー1" : "あなた";
      fcLabel.textContent = opponentType === 'pvp' ? "プレイヤー2" : getCpuName();
    }
  }

  if (window.isOnlineMode) {
    if (window.netSendAction) {
      window.netSendAction({ type: 'surrender' });
    }
    const opName = window.formatDisplayName ? window.formatDisplayName(window.remotePlayerName) : "相手";
    winnerText.textContent = `投了 (${opName}の勝ち)`;
    winnerText.className = "lose";
  } else if (opponentType === 'pvp') {
    const winnerName = currentTurn === playerColor ? "プレイヤー2" : "プレイヤー1";
    winnerText.textContent = `投了 (${winnerName}の勝ち)`;
    winnerText.className = "lose";
  } else {
    winnerText.textContent = `投了 (${getCpuName()}の勝ち)`;
    winnerText.className = "lose";
  }

  const copyBtn = document.getElementById('btn-copy-record');
  if (copyBtn) {
    const isNormal = (!isManosabaMode && !isSpecialMode);
    if (isNormal && (opponentType === 'cpu' || window.isOnlineMode)) {
      copyBtn.style.display = 'block';
    } else {
      copyBtn.style.display = 'none';
    }
  }
  gameOverModal.style.display = 'flex';
  if (window.isOnlineMode && window.netFinishGame) {
    window.netFinishGame();
  }
}

// 相手が魔法を使用したときの同期ハンドラ（モーダル表示中・アニメ中・自動パス中はキューで順次実行）
function applyRemoteMagic(data) {
  if (gameEnded) return;

  // 魔法使用効果音を再生
  const effectiveRemoteSpellId = data.yukiChosenSpellId || data.spellId;
  if (effectiveRemoteSpellId) {
    playMagicSound(effectiveRemoteSpellId);
  }

  const isHiro = data.spellId === 2 || data.yukiChosenSpellId === 2;

  // 相手の手札（cpuMagics）の該当カードを使用済みにする（ヒロ以外）
  if (!isHiro && data.usedIndex !== undefined && cpuMagics[data.usedIndex]) {
    cpuMagics[data.usedIndex].used = true;
  }

  // 二階堂ヒロ（ID: 2）の場合、手札の反映はモーダル確認後のシャッフルアニメーションで行うため一時保存
  let pendingCpuMagics = null;
  let pendingPlayerMagics = null;
  let pendingCpuUsedIds = null;
  let pendingPlayerUsedIds = null;

  if (data.casterPlayerMagicsJson) {
    pendingCpuMagics = JSON.parse(data.casterPlayerMagicsJson);
  } else if (data.casterPlayerMagics) {
    pendingCpuMagics = JSON.parse(JSON.stringify(data.casterPlayerMagics));
  }

  if (data.casterCpuMagicsJson) {
    pendingPlayerMagics = JSON.parse(data.casterCpuMagicsJson);
  } else if (data.casterCpuMagics) {
    pendingPlayerMagics = JSON.parse(JSON.stringify(data.casterCpuMagics));
  }

  if (data.casterPlayerUsedIds) {
    pendingCpuUsedIds = new Set(data.casterPlayerUsedIds);
  }
  if (data.casterCpuUsedIds) {
    pendingPlayerUsedIds = new Set(data.casterCpuUsedIds);
  }

  // 二階堂ヒロ以外は即座に手札配列を同期
  if (!isHiro) {
    if (pendingCpuMagics) cpuMagics = pendingCpuMagics;
    if (pendingPlayerMagics) playerMagics = pendingPlayerMagics;
    if (pendingCpuUsedIds) cpuUsedMagicIds = pendingCpuUsedIds;
    if (pendingPlayerUsedIds) playerUsedMagicIds = pendingPlayerUsedIds;
  }

  // 盤面と特殊効果状態を確実に復元
  if (data.boardJson) {
    board = JSON.parse(data.boardJson);
  } else if (data.board) {
    board = JSON.parse(JSON.stringify(data.board));
  }

  if (data.fireStatesJson) {
    fireStates = JSON.parse(data.fireStatesJson);
  } else if (data.fireStates) {
    fireStates = JSON.parse(JSON.stringify(data.fireStates));
  }

  if (data.specialStonesJson) {
    specialStones = JSON.parse(data.specialStonesJson);
  } else if (data.specialStones) {
    specialStones = JSON.parse(JSON.stringify(data.specialStones));
  }

  forcedOpponentMove = data.forcedOpponentMove || null;
  bannedOpponentMove = data.bannedOpponentMove || null;

  playerMagicBlocked = data.opMagicBlocked || 0;
  cpuMagicBlocked = data.myMagicBlocked || 0;

  if (typeof data.timeLeft === 'number') {
    cpuTimeLeft = data.timeLeft;
    updateTimerDisplay();
  }

  const opponentColor = window.myOnlineColor === BLACK ? WHITE : BLACK;
  lastPlacedMove = { type: 'magic', player: opponentColor };
  currentMoveHistory += "XX";

  // モーダルが出る前に即座に盤面を更新（ヒロ以外は手札も即時更新）
  updateBoardDOM();
  if (!isHiro) {
    renderMagics();
  }

  // モーダルでお知らせ
  const modal = document.getElementById('cpu-magic-modal');
  const msgEl = document.getElementById('cpu-magic-message');
  const btnClose = document.getElementById('btn-close-cpu-magic');

  if (modal && msgEl && btnClose) {
    if (activeCpuMagicCloseHandler) {
      btnClose.removeEventListener('click', activeCpuMagicCloseHandler);
      activeCpuMagicCloseHandler = null;
    }

    const opName = window.formatDisplayName ? window.formatDisplayName(window.remotePlayerName) : "相手";
    const isOpponentHandVisible = (opponentType === 'pvp' && !window.isOnlineMode) || cpuMagicRevealed;
    const isMerleRevertedStone = !!(data.bannedOpponentMove || bannedOpponentMove);
    msgEl.innerHTML = getRemoteMagicMessageHtml(opName, data.spellId, data.spellName, {
      deletedCardName: data.deletedCardName,
      disabledCardName: data.disabledCardName,
      copiedCardName: isOpponentHandVisible ? data.copiedCardName : null,
      merleRevertedStone: isMerleRevertedStone,
      yukiChosenSpellId: data.yukiChosenSpellId,
      yukiChosenSpellName: data.yukiChosenSpellName
    });
    isRemoteMagicModalOpen = true;
    modal.style.display = 'flex';

    const closeHandler = () => {
      modal.style.display = 'none';
      btnClose.removeEventListener('click', closeHandler);
      if (activeCpuMagicCloseHandler === closeHandler) activeCpuMagicCloseHandler = null;

      // 二階堂ヒロ(ID: 2)の場合、モーダル確認後に山札戻し→配りアニメーションを経てカードを更新
      if (isHiro) {
        isCPUThinking = true;
        returnMagicsToDeckAnimation(() => {
          // 山札に戻りきったタイミングで新しい手札配列を適用
          if (pendingCpuMagics) cpuMagics = pendingCpuMagics;
          if (pendingPlayerMagics) playerMagics = pendingPlayerMagics;
          if (pendingCpuUsedIds) cpuUsedMagicIds = pendingCpuUsedIds;
          if (pendingPlayerUsedIds) playerUsedMagicIds = pendingPlayerUsedIds;

          distributeMagicsAnimation(() => {
            isCPUThinking = false;
            isRemoteMagicModalOpen = false;
            renderMagics('all');
            updateBoardDOM();
            currentTurn = window.myOnlineColor; // 自分の番へ交代！
            updateGameState();
            drainRemoteActionQueue();
          });
        });
      } else {
        isRemoteMagicModalOpen = false;
        renderMagics();
        updateBoardDOM();
        currentTurn = window.myOnlineColor; // 自分の番へ交代！
        updateGameState();
        drainRemoteActionQueue();
      }
    };
    activeCpuMagicCloseHandler = closeHandler;
    btnClose.addEventListener('click', closeHandler);
  } else {
    if (isHiro) {
      if (pendingCpuMagics) cpuMagics = pendingCpuMagics;
      if (pendingPlayerMagics) playerMagics = pendingPlayerMagics;
      if (pendingCpuUsedIds) cpuUsedMagicIds = pendingCpuUsedIds;
      if (pendingPlayerUsedIds) playerUsedMagicIds = pendingPlayerUsedIds;
    }
    renderMagics();
    updateBoardDOM();
    currentTurn = window.myOnlineColor; // 自分の番へ交代！
    updateGameState();
    drainRemoteActionQueue();
  }
}

window.handleRemoteMagic = function(data) {
  if (gameEnded) return;
  remoteActionQueue.push({ kind: 'magic', data });
  drainRemoteActionQueue();
};

// 相手がマーゴでカードをコピーしたときの同期ハンドラ
function applyRemoteMargoCopy(data) {
  if (gameEnded) return;
  playMagicSound(data.yukiChosenSpellId || data.spellId || 7);

  if (data.casterPlayerMagicsJson) {
    cpuMagics = JSON.parse(data.casterPlayerMagicsJson);
  } else if (data.casterPlayerMagics) {
    cpuMagics = JSON.parse(JSON.stringify(data.casterPlayerMagics));
  }

  if (data.casterPlayerUsedIds) {
    cpuUsedMagicIds = new Set(data.casterPlayerUsedIds);
  }

  if (data.usedIndex !== undefined && cpuMagics[data.usedIndex]) {
    cpuMagics[data.usedIndex].used = false;
    cpuUsedMagicIds.delete(getMagicTrueId(cpuMagics[data.usedIndex].spell));
  } else {
    cpuUsedMagicIds.delete(7);
  }

  if (typeof data.timeLeft === 'number') {
    cpuTimeLeft = data.timeLeft;
    updateTimerDisplay();
  }

  renderMagics();
  if (cpuMagicRevealed) {
    renderMagics('cpu');
  }

  const opponentColor = window.myOnlineColor === 1 ? 2 : 1;
  currentTurn = opponentColor;
  updateTurnUI();
  updateBoardDOM();

  const modal = document.getElementById('cpu-magic-modal');
  const msgEl = document.getElementById('cpu-magic-message');
  const btnClose = document.getElementById('btn-close-cpu-magic');

  if (modal && msgEl && btnClose) {
    if (activeCpuMagicCloseHandler) {
      btnClose.removeEventListener('click', activeCpuMagicCloseHandler);
      activeCpuMagicCloseHandler = null;
    }

    const opName = window.formatDisplayName ? window.formatDisplayName(window.remotePlayerName) : "相手";
    const isOpponentHandVisible = (opponentType === 'pvp' && !window.isOnlineMode) || cpuMagicRevealed;
    msgEl.innerHTML = getRemoteMagicMessageHtml(opName, 7, data.spellName || "宝生マーゴ（モノマネ）", {
      copiedCardName: isOpponentHandVisible ? data.copiedCardName : null,
      yukiChosenSpellId: data.yukiChosenSpellId,
      yukiChosenSpellName: data.yukiChosenSpellName
    });
    isRemoteMagicModalOpen = true;
    modal.style.display = 'flex';

    const closeHandler = () => {
      modal.style.display = 'none';
      btnClose.removeEventListener('click', closeHandler);
      if (activeCpuMagicCloseHandler === closeHandler) activeCpuMagicCloseHandler = null;
      isRemoteMagicModalOpen = false;
      drainRemoteActionQueue();
    };
    activeCpuMagicCloseHandler = closeHandler;
    btnClose.addEventListener('click', closeHandler);
  }
}

window.handleRemoteMargoCopy = function(data) {
  if (gameEnded) return;
  remoteActionQueue.push({ kind: 'magic_margo_copy', data });
  drainRemoteActionQueue();
};

window.handleRemoteSurrender = function() {
  if (gameEnded) return;
  gameEnded = true; isCPUThinking = false; resetOnlineAsyncState(); surrenderBtn.style.display = 'none';
  if (undoBtn) undoBtn.style.display = 'none';
  if (galleryBtn) galleryBtn.style.display = 'none';
  if (onlineGameTimer) { clearInterval(onlineGameTimer); onlineGameTimer = null; }
  finalPlayerScore.textContent = playerScores[playerColor]; finalCpuScore.textContent = playerScores[cpuColor];
  const fpLabel = document.getElementById('final-player-label');
  const fcLabel = document.getElementById('final-cpu-label');
  if (fpLabel && fcLabel) {
    if (window.isOnlineMode) {
      fpLabel.textContent = window.formatDisplayName ? window.formatDisplayName(window.localPlayerName) : "あなた";
      fcLabel.textContent = window.formatDisplayName ? window.formatDisplayName(window.remotePlayerName) : "相手";
    } else {
      fpLabel.textContent = opponentType === 'pvp' ? "プレイヤー1" : "あなた";
      fcLabel.textContent = opponentType === 'pvp' ? "プレイヤー2" : getCpuName();
    }
  }

  winnerText.textContent = "相手が投了しました (あなたの勝ち！)";
  winnerText.className = "win";

  const copyBtn = document.getElementById('btn-copy-record');
  if (copyBtn) {
    const isNormal = (!isManosabaMode && !isSpecialMode);
    if (isNormal && (opponentType === 'cpu' || window.isOnlineMode)) {
      copyBtn.style.display = 'block';
    } else {
      copyBtn.style.display = 'none';
    }
  }
  gameOverModal.style.display = 'flex';
  if (window.isOnlineMode && window.netFinishGame) {
    window.netFinishGame();
  }
};

function endGame() {
  if (gameEnded) return;
  gameEnded = true; resetOnlineAsyncState(); surrenderBtn.style.display = 'none';
  if (undoBtn) undoBtn.style.display = 'none';
  if (galleryBtn) galleryBtn.style.display = 'none';
  if (onlineGameTimer) { clearInterval(onlineGameTimer); onlineGameTimer = null; }
  const pScore = playerScores[playerColor]; const cScore = playerScores[cpuColor];
  finalPlayerScore.textContent = pScore; finalCpuScore.textContent = cScore;
  const fpLabel = document.getElementById('final-player-label');
  const fcLabel = document.getElementById('final-cpu-label');
  if (fpLabel && fcLabel) {
    if (window.isOnlineMode) {
      fpLabel.textContent = window.formatDisplayName ? window.formatDisplayName(window.localPlayerName) : "あなた";
      fcLabel.textContent = window.formatDisplayName ? window.formatDisplayName(window.remotePlayerName) : "相手";
    } else {
      fpLabel.textContent = opponentType === 'pvp' ? "プレイヤー1" : "あなた";
      fcLabel.textContent = opponentType === 'pvp' ? "プレイヤー2" : getCpuName();
    }
  }
  isCPUThinking = false;

  if (window.isOnlineMode) {
    if (pScore > cScore) {
      winnerText.textContent = "あなたの勝ち！";
      winnerText.className = "win";
    } else if (cScore > pScore) {
      const opName = window.formatDisplayName ? window.formatDisplayName(window.remotePlayerName) : "相手";
      winnerText.textContent = `${opName}の勝ち！`;
      winnerText.className = "lose";
    } else {
      winnerText.textContent = "引き分け！";
      winnerText.className = "draw";
    }
  } else if (pScore > cScore) {
    winnerText.textContent = opponentType === 'pvp' ? "プレイヤー1の勝ち！" : "あなたの勝ち！";
    winnerText.className = "win";
  } else if (cScore > pScore) {
    winnerText.textContent = opponentType === 'pvp' ? "プレイヤー2の勝ち！" : `${getCpuName()}の勝ち！`;
    winnerText.className = "lose";
  } else {
    winnerText.textContent = "引き分け！";
    winnerText.className = "draw";
  }

  const copyBtn = document.getElementById('btn-copy-record');
  if (copyBtn) {
    const isNormal = (!isManosabaMode && !isSpecialMode);
    if (isNormal && (opponentType === 'cpu' || window.isOnlineMode)) {
      copyBtn.style.display = 'block';
    } else {
      copyBtn.style.display = 'none';
    }
  }
  gameOverModal.style.display = 'flex';
  if (window.isOnlineMode && window.netFinishGame) {
    window.netFinishGame();
  }
}

// 各種ボタン類のイベント登録
const btnCopyRecord = document.getElementById('btn-copy-record');
if (btnCopyRecord) {
  btnCopyRecord.addEventListener('click', () => {
    navigator.clipboard.writeText(currentMoveHistory).then(() => {
      alert("棋譜をコピーしました。");
    }).catch(err => {
      console.error(err);
    });
  });
}
document.getElementById('btn-cancel-surrender').addEventListener('click', () => confirmSurrenderModal.style.display = 'none');
document.getElementById('btn-confirm-surrender').addEventListener('click', () => { confirmSurrenderModal.style.display = 'none'; surrenderGame(); });

// 効果音の音量スライダーイベント
if (volumeSlider) {
  volumeSlider.addEventListener('input', (e) => {
    const vol = parseFloat(e.target.value);
    allSounds.forEach(s => { s.volume = vol; s.muted = (vol === 0); });
    if (vol === 0) volumeIcon.textContent = "🔇";
    else if (vol < 0.5) volumeIcon.textContent = "🔉";
    else volumeIcon.textContent = "🔊";
  });

  // アイコンクリックでオン/オフの切り替え
  let lastVolume = 0.5;
  volumeIcon.addEventListener('click', () => {
    const currentVol = allSounds[0].volume;
    if (currentVol > 0) {
      lastVolume = currentVol;
      volumeSlider.value = 0;
      allSounds.forEach(s => { s.volume = 0; s.muted = true; });
      volumeIcon.textContent = "🔇";
    } else {
      volumeSlider.value = lastVolume || 0.5;
      allSounds.forEach(s => { s.volume = volumeSlider.value; s.muted = false; });
      volumeIcon.textContent = allSounds[0].volume >= 0.5 ? "🔊" : "🔉";
    }
  });
}

// BGMの音量スライダーイベント
if (bgmVolumeSlider) {
  bgmVolumeSlider.addEventListener('input', (e) => {
    const vol = parseFloat(e.target.value);
    bgmSound.volume = vol; bgmSound.muted = (vol === 0);
    if (vol === 0) bgmVolumeIcon.textContent = "🔇";
    else if (vol < 0.5) bgmVolumeIcon.textContent = "🔉";
    else bgmVolumeIcon.textContent = "🔊";
  });

  let bgmLastVolume = 0.05;
  bgmVolumeIcon.addEventListener('click', () => {
    const currentVol = bgmSound.volume;
    if (currentVol > 0) {
      bgmLastVolume = currentVol;
      bgmVolumeSlider.value = 0;
      bgmSound.volume = 0; bgmSound.muted = true;
      bgmVolumeIcon.textContent = "🔇";
    } else {
      bgmVolumeSlider.value = bgmLastVolume || 0.05;
      bgmSound.volume = bgmVolumeSlider.value; bgmSound.muted = false;
      bgmVolumeIcon.textContent = bgmSound.volume >= 0.5 ? "🔊" : "🔉";
    }
  });
}

// まじかるモードのルール表示用
document.getElementById('btn-show-rules')?.addEventListener('click', () => document.getElementById('rules-modal').style.display = 'flex');
document.getElementById('btn-close-rules')?.addEventListener('click', () => document.getElementById('rules-modal').style.display = 'none');

btnPlayBlack.addEventListener('click', () => {
  bgmSound.play().catch(e => console.warn(e));
  initGame(BLACK);
});

btnPlayWhite.addEventListener('click', () => {
  bgmSound.play().catch(e => console.warn(e));
  initGame(WHITE);
});

/* PVP play button */
const btnPlayPvp = document.getElementById('btn-play-pvp');
if (btnPlayPvp) {
  btnPlayPvp.addEventListener('click', () => {
    bgmSound.play().catch(e => console.warn(e));
    initGame(BLACK);
  });
}

// オンライン対戦：マッチング開始ボタン
const btnStartMatching = document.getElementById('btn-start-matching');
if (btnStartMatching) {
  btnStartMatching.addEventListener('click', () => {
    // 既にマッチング待機中であれば停止する
    if (window.isMatchingWaiting) {
      if (window.netCancelMatching) {
        window.netCancelMatching();
      }
      return;
    }

    // マッチング開始処理
    const playerName = document.getElementById('online-player-name').value.trim();
    const password = document.getElementById('online-password').value.trim();
    const statusMsg = document.getElementById('online-status-msg');

    if (!playerName) {
      if (statusMsg) statusMsg.textContent = "プレイヤー名を入力してください。";
      return;
    }

    localStorage.setItem('othelloPlayerName', playerName);
    if (statusMsg) statusMsg.textContent = "マッチング中...";

    // 「マッチング停止」ボタンに切り替える
    if (window.updateMatchingButtonUI) {
      window.updateMatchingButtonUI(true);
    }

    bgmSound.play().catch(e => console.warn(e));
    if (window.netMatchmake) window.netMatchmake(password, playerName);
  });
}
surrenderBtn.addEventListener('click', () => { if (!gameEnded) confirmSurrenderModal.style.display = 'flex'; });
if (undoBtn) undoBtn.addEventListener('click', undoMove);
restartBtn.addEventListener('click', () => {
  if (window.netFinishGame) window.netFinishGame();
  if (window.netCleanup) window.netCleanup(true);
  gameOverModal.style.display = 'none';
  titleScreenModal.style.display = 'flex';

  window.isOnlineMode = false;
  if (undoBtn) undoBtn.style.display = 'none';
  if (galleryBtn) galleryBtn.style.display = 'none';
  undoSnapshot = null;
  pendingUndoSnapshot = null;
  btnPlayBlack.disabled = false;
  btnPlayWhite.disabled = false;
  const pvpBtn = document.getElementById('btn-play-pvp');
  if (pvpBtn) pvpBtn.disabled = false;
  if (window.updateMatchingButtonUI) window.updateMatchingButtonUI(false);
  const statusMsg = document.getElementById('online-status-msg');
  if (statusMsg) statusMsg.textContent = "";

  // タイトルを再表示
  const gameHeader = document.getElementById('game-header');
  if (gameHeader) gameHeader.style.display = 'none';
});

// 設定モーダルの開閉
const settingsBtn = document.getElementById('settings-btn');
const settingsModal = document.getElementById('settings-modal');
const btnCloseSettings = document.getElementById('btn-close-settings');

if (settingsBtn && settingsModal && btnCloseSettings) {
  settingsBtn.addEventListener('click', () => {
    // まじかるモード（特殊モード含む）の場合のみ、魔法一覧ボタンを表示
    const magicListContainer = document.getElementById('settings-magic-list-container');
    if (magicListContainer) {
      magicListContainer.style.display = isManosabaMode ? 'block' : 'none';
    }
    settingsModal.style.display = 'flex';
  });
  btnCloseSettings.addEventListener('click', () => {
    settingsModal.style.display = 'none';
  });
}

// 設定から魔法一覧を開く
document.getElementById('btn-settings-rules')?.addEventListener('click', () => {
  const settingsModal = document.getElementById('settings-modal');
  if (settingsModal) settingsModal.style.display = 'none';
  document.getElementById('rules-modal').style.display = 'flex';
});

// モード切替のUI制御
function updateModeUI() {
  const normalContainer = document.getElementById('normal-opponent-container');
  const manosabaContainer = document.getElementById('manosaba-opponent-container');
  const specialContainer = document.getElementById('special-opponent-container');
  const specialModeLabel = document.getElementById('special-mode-label');
  const onlineSettings = document.getElementById('online-settings');
  const localButtons = document.getElementById('local-play-buttons');
  const onlineButtons = document.getElementById('online-play-buttons');
  const pvpButtons = document.getElementById('pvp-play-buttons');
  const opType = document.querySelector('input[name="opponent-type"]:checked')?.value || 'cpu';
  let mode = document.querySelector('input[name="game-mode"]:checked')?.value || 'manosaba';

  // オンライン対戦用設定と開始ボタンの表示分岐
  if (onlineSettings) {
    onlineSettings.style.display = opType === 'online' ? 'block' : 'none';
    if (opType !== 'online' && window.isMatchingWaiting && window.netCancelMatching) { window.netCancelMatching(); }
    if (opType === 'online') {
      const savedName = localStorage.getItem('othelloPlayerName') || '';
      const nameInput = document.getElementById('online-player-name');
      if (nameInput && !nameInput.value) {
        nameInput.value = savedName;
      }
    }
  }

  if (localButtons && onlineButtons) {
    if (opType === 'online') {
      localButtons.style.display = 'none';
      if (pvpButtons) pvpButtons.style.display = 'none';
      onlineButtons.style.display = 'block';
    } else if (opType === 'pvp') {
      localButtons.style.display = 'none';
      if (pvpButtons) pvpButtons.style.display = 'block';
      onlineButtons.style.display = 'none';
    } else {
      localButtons.style.display = 'flex';
      if (pvpButtons) pvpButtons.style.display = 'none';
      onlineButtons.style.display = 'none';
    }
  }

  if (opType === 'pvp' || opType === 'online') {
    if (specialModeLabel) specialModeLabel.style.display = 'none';
    if (mode === 'special') {
      document.querySelector('input[name="game-mode"][value="manosaba"]').checked = true;
      mode = 'manosaba';
    }
  } else {
    if (specialModeLabel) specialModeLabel.style.display = 'inline-flex';
  }

  if (opType === 'cpu') {
    if (mode === 'special') {
      if (normalContainer) normalContainer.style.display = 'none';
      if (manosabaContainer) manosabaContainer.style.display = 'none';
      if (specialContainer) specialContainer.style.display = 'block';
    } else if (mode === 'manosaba') {
      if (normalContainer) normalContainer.style.display = 'none';
      if (manosabaContainer) manosabaContainer.style.display = 'block';
      if (specialContainer) specialContainer.style.display = 'none';
    } else {
      if (normalContainer) normalContainer.style.display = 'block';
      if (manosabaContainer) manosabaContainer.style.display = 'none';
      if (specialContainer) specialContainer.style.display = 'none';
    }
  } else {
    if (normalContainer) normalContainer.style.display = 'none';
    if (manosabaContainer) manosabaContainer.style.display = 'none';
    if (specialContainer) specialContainer.style.display = 'none';
  }
  updateUndoButtonUI();
  updateGalleryButtonUI();
}

document.getElementsByName('opponent-type').forEach(radio => radio.addEventListener('change', () => {
  const manosabaRadio = document.querySelector('input[name="game-mode"][value="manosaba"]');
  if (manosabaRadio) manosabaRadio.checked = true;
  updateModeUI();
}));
document.getElementsByName('game-mode').forEach(radio => radio.addEventListener('change', updateModeUI));

// 二階堂ヒロ(裏) 選択時に裏でEgaroucid AIを非同期ロード
function checkLazyLoadAI() {
  const selectedNormalDiff = document.querySelector('input[name="cpu-difficulty-normal"]:checked');
  if (selectedNormalDiff && (selectedNormalDiff.value === '16' || selectedNormalDiff.value === '15')) {
    loadEgaroucidAI();
  }
}
document.getElementsByName('cpu-difficulty-normal').forEach(radio => radio.addEventListener('change', checkLazyLoadAI));

// 初期状態反映
updateModeUI();
checkLazyLoadAI();

function margoMassCopy(callback) {
  if (isSpecialMode && opponentType === 'cpu' && getCpuName() === '宝生マーゴ') {
    let oldIsCPUThinking = isCPUThinking;
    isCPUThinking = true;

    for (let i = 0; i < 5; i++) {
      if (playerMagics[i]) {
        cpuMagics[i] = { spell: playerMagics[i].spell, used: false };
      }
    }

    const modal = document.getElementById('cpu-magic-modal');
    const msgEl = document.getElementById('cpu-magic-message');
    const btnClose = document.getElementById('btn-close-cpu-magic');

    msgEl.textContent = `宝生マーゴは魔法を5回使用しました！`;
    modal.style.display = 'flex';

    const closeHandler = () => {
      modal.style.display = 'none';
      btnClose.removeEventListener('click', closeHandler);
      renderMagics('all');
      isCPUThinking = oldIsCPUThinking;
      if (callback) callback();
    };
    btnClose.addEventListener('click', closeHandler);
  } else {
    if (callback) callback();
  }
}
// Ensure play buttons are not disabled on load
if (typeof btnPlayBlack !== 'undefined' && btnPlayBlack) btnPlayBlack.disabled = false;
if (typeof btnPlayWhite !== 'undefined' && btnPlayWhite) btnPlayWhite.disabled = false;
const btnPlayPvpInit = document.getElementById('btn-play-pvp');
if (btnPlayPvpInit) btnPlayPvpInit.disabled = false;
const pvpBtn = document.getElementById('btn-play-pvp');
if (pvpBtn) pvpBtn.disabled = false;

// Global export of initGame
window.initGame = initGame;


// ==========================================
// 魔法カード図鑑 (フルスクリーンイラスト一覧)
// ==========================================

const MAGIC_GALLERY_DATA = [
  {
    id: 1,
    name: "桜羽エマ",
    spellName: "魔女殺し",
    category: "妨害",
    categoryColor: { bg: 'rgba(239, 68, 68, 0.18)', color: '#f87171', border: 'rgba(239, 68, 68, 0.35)' },
    targetType: "対象: 相手手札",
    desc: "相手の手札にある魔法カードを物理的に1枚打ち消す（消滅させる）。実質的に相手の手札を永続的に1枚減らします。",
    advice: "相手の強力な手札を先手を打って潰せる強力な妨害。初手や序盤に使うことで相手の戦術を大きく制限できます。"
  },
  {
    id: 2,
    name: "二階堂ヒロ",
    spellName: "死に戻り",
    category: "手札・補助",
    categoryColor: { bg: 'rgba(59, 130, 246, 0.18)', color: '#60a5fa', border: 'rgba(59, 130, 246, 0.35)' },
    targetType: "対象: 双方の手札",
    desc: "自分と相手の魔法をそれぞれの使用状態を維持したまま、山札から新しく引き直します。",
    advice: "手札の魔法が状況に合わない時のリロールに最適。ただし、既に使用した魔法は再度引いても使用不可のままです。"
  },
  {
    id: 3,
    name: "夏目アンアン",
    spellName: "洗脳",
    category: "妨害",
    categoryColor: { bg: 'rgba(239, 68, 68, 0.18)', color: '#f87171', border: 'rgba(239, 68, 68, 0.35)' },
    targetType: "対象: 次の着手マス",
    desc: "次の相手のターンに石を置くマスを指定し、そこにしか置けなくします（相手に置けるマスがない場合は発動不可）。",
    advice: "相手に隅（角）や危険なマスを強制的に取らせたり、自分の有利な展開を確定させたりできる戦局決定打の1枚。"
  },
  {
    id: 4,
    name: "城ケ崎ノア",
    spellName: "液体操作",
    category: "盤面操作",
    categoryColor: { bg: 'rgba(16, 185, 129, 0.18)', color: '#34d399', border: 'rgba(16, 185, 129, 0.35)' },
    targetType: "対象: 盤面の石1つ",
    desc: "盤面上の任意の石1つを、指定した色（黒または白）に直接書き換えます。",
    advice: "角の石を自分の色に塗り替えたり、相手の挟むルートを遮断・自分の挟む起点を作ったりと応用範囲が極めて広いです。"
  },
  {
    id: 5,
    name: "蓮見レイア",
    spellName: "視線誘導",
    category: "妨害",
    categoryColor: { bg: 'rgba(239, 68, 68, 0.18)', color: '#f87171', border: 'rgba(239, 68, 68, 0.35)' },
    targetType: "対象: 相手手札",
    desc: "相手の手札の魔法1つをランダムで使用済み（使用不可）にします。",
    advice: "相手の未使用魔法を不発にできる妨害。相手の手札が少ない時ほどキーカードを狙い撃ちしやすくなります。"
  },
  {
    id: 6,
    name: "佐伯ミリア",
    spellName: "入れ替わり",
    category: "盤面操作",
    categoryColor: { bg: 'rgba(16, 185, 129, 0.18)', color: '#34d399', border: 'rgba(16, 185, 129, 0.35)' },
    targetType: "対象: 自分と相手の石各1つ",
    desc: "盤面上の自分の石1つと、相手の石1つの場所をそのまま入れ替えます。",
    advice: "相手が確保した角の石と、盤面中央の自分の石をスワップして角を奪い取るコンボが極めて強力です。"
  },
  {
    id: 7,
    name: "宝生マーゴ",
    spellName: "モノマネ",
    category: "手札・補助",
    categoryColor: { bg: 'rgba(59, 130, 246, 0.18)', color: '#60a5fa', border: 'rgba(59, 130, 246, 0.35)' },
    targetType: "対象: 相手の未使用魔法",
    desc: "相手の未使用魔法を1つコピーして自分のカードとして上書きします。※コピー時はターンを消費しません。",
    advice: "相手の切り札を奪って即座に使える万能カード。ターン消費がないため、コピー後にそのまま連続使用できます。"
  },
  {
    id: 8,
    name: "黒部ナノカ",
    spellName: "幻視",
    category: "妨害",
    categoryColor: { bg: 'rgba(239, 68, 68, 0.18)', color: '#f87171', border: 'rgba(239, 68, 68, 0.35)' },
    targetType: "対象: 相手プレイヤー",
    desc: "相手は発動から3ターンの間、一切の魔法を使用できなくなります。",
    advice: "終盤のラッシュやコンボを封じるのに最適。相手が魔法を使えない間に安全に盤面を固めることができます。"
  },
  {
    id: 9,
    name: "紫藤アリサ",
    spellName: "発火",
    category: "盤面操作",
    categoryColor: { bg: 'rgba(16, 185, 129, 0.18)', color: '#34d399', border: 'rgba(16, 185, 129, 0.35)' },
    targetType: "対象: 盤面のマス",
    desc: "選択したマスを発火させます。3ターン後にそこにある石は消滅します。",
    advice: "角や重要マスに置かれた相手の石を消滅させるプレッシャーを与えたり、相手の着手計画を狂わせることができます。"
  },
  {
    id: 10,
    name: "橘シェリー",
    spellName: "怪力",
    category: "盤面操作",
    categoryColor: { bg: 'rgba(16, 185, 129, 0.18)', color: '#34d399', border: 'rgba(16, 185, 129, 0.35)' },
    targetType: "対象: 盤面全体",
    desc: "現在配置されているすべての石の数を維持したまま、ランダムなマスに置き直します。",
    advice: "大劣勢の盤面を一発でリセットして大逆転を狙えるカオス魔法。確定石を崩したい時のギャンブルにも。"
  },
  {
    id: 11,
    name: "遠野ハンナ",
    spellName: "浮遊",
    category: "盤面操作",
    categoryColor: { bg: 'rgba(16, 185, 129, 0.18)', color: '#34d399', border: 'rgba(16, 185, 129, 0.35)' },
    targetType: "対象: 石1つと空きマス",
    desc: "盤面上の任意の石1つを、別の空いているマスへ移動させます。",
    advice: "自分の石を角へ移動させて安全地帯を作ったり、相手の石を危険な位置へ移動させて挟みやすくできます。"
  },
  {
    id: 12,
    name: "沢渡ココ",
    spellName: "千里眼",
    category: "手札・補助",
    categoryColor: { bg: 'rgba(59, 130, 246, 0.18)', color: '#60a5fa', border: 'rgba(59, 130, 246, 0.35)' },
    targetType: "対象: 相手の伏せ手札",
    desc: "相手の伏せられている手札の魔法をすべて公開（表向き）にします。",
    advice: "相手が何の魔法を持っているかを完全に把握できるため、奇襲（アンアンやメルル等）への警戒・対策が立てやすくなります。"
  },
  {
    id: 13,
    name: "氷上メルル",
    spellName: "治療",
    category: "特殊",
    categoryColor: { bg: 'rgba(236, 72, 153, 0.18)', color: '#f472b6', border: 'rgba(236, 72, 153, 0.35)' },
    targetType: "対象: 直前の1手",
    desc: "盤面を1ターン前（相手が打つ前）の状態まで時を戻します。さらに、相手が直前に打っていたマスを封鎖します。",
    advice: "相手が角を取ったり大量反転させた手を丸ごとキャンセルし、そのマスを封鎖する最強クラスの時間遡行魔法です。"
  },
  {
    id: 14,
    name: "月代ユキ",
    spellName: "■■",
    category: "特殊",
    categoryColor: { bg: 'rgba(236, 72, 153, 0.18)', color: '#f472b6', border: 'rgba(236, 72, 153, 0.35)' },
    targetType: "対象: 13種の魔法",
    desc: "13種類の魔法の中から好きなものを1つ選んで使用します。（※初期手札には含まれず、自分が二階堂ヒロの死に戻りを使用した際、一定の確率で自分の手札に加わります）",
    advice: "使用済みの魔法も含めて状況に応じた最強の1枚を繰り出せる切り札です。"
  }
];

function renderMagicGallery(filterCategory) {
  if (!filterCategory) filterCategory = 'all';
  const gridEl = document.getElementById('gallery-card-grid');
  if (!gridEl) return;

  const filtered = filterCategory === 'all'
    ? MAGIC_GALLERY_DATA
    : MAGIC_GALLERY_DATA.filter(function(m) { return m.category === filterCategory; });

  let cardsHtml = '';
  for (let i = 0; i < filtered.length; i++) {
    const m = filtered[i];
    const imgSrc = (typeof MAGIC_IMAGES !== 'undefined' && MAGIC_IMAGES[m.id]) ? MAGIC_IMAGES[m.id] : ('img/' + m.id + '.png');
    cardsHtml += '<div class="gallery-card">' +
      '<div class="gallery-card-img-wrap">' +
        '<img src="' + imgSrc + '" alt="' + m.name + '（' + m.spellName + '）" class="gallery-card-img" loading="lazy">' +
      '</div>' +
      '<div class="gallery-card-content">' +
        '<div class="gallery-card-header">' +
          '<div class="gallery-card-name-row">' +
            '<span class="gallery-card-name">' + m.name + '</span>' +
            '<span class="gallery-card-spell">【' + m.spellName + '】</span>' +
          '</div>' +
          '<div class="gallery-card-tags">' +
            '<span class="gallery-tag" style="background:' + m.categoryColor.bg + '; color:' + m.categoryColor.color + '; border:1px solid ' + m.categoryColor.border + ';">' + m.category + '系</span>' +
            '<span class="gallery-tag gallery-tag-target">' + m.targetType + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="gallery-card-desc">' + m.desc + '</div>' +
      '</div>' +
    '</div>';
  }

  gridEl.innerHTML = cardsHtml;
}

function openMagicGallery() {
  const modal = document.getElementById('magic-gallery-modal');
  if (!modal) return;

  // フィルターボタンを「すべて」にリセット
  document.querySelectorAll('.gallery-filter-btn').forEach(function(btn) {
    if (btn.dataset.filter === 'all') {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });

  renderMagicGallery('all');
  modal.style.display = 'flex';

  const scrollArea = modal.querySelector('.gallery-scroll-area');
  if (scrollArea) scrollArea.scrollTop = 0;
}

function closeMagicGallery() {
  const modal = document.getElementById('magic-gallery-modal');
  if (modal) modal.style.display = 'none';
}

// イベントリスナーの初期化
const btnShowGallery = document.getElementById('btn-show-gallery');
if (btnShowGallery) {
  btnShowGallery.addEventListener('click', openMagicGallery);
}

const btnSettingsGallery = document.getElementById('btn-settings-gallery');
if (btnSettingsGallery) {
  btnSettingsGallery.addEventListener('click', function() {
    const sModal = document.getElementById('settings-modal');
    if (sModal) sModal.style.display = 'none';
    openMagicGallery();
  });
}


if (galleryBtn) {
  galleryBtn.addEventListener('click', openMagicGallery);
}

const btnCloseGallery = document.getElementById('btn-close-gallery');
if (btnCloseGallery) {
  btnCloseGallery.addEventListener('click', closeMagicGallery);
}

const magicGalleryModal = document.getElementById('magic-gallery-modal');
if (magicGalleryModal) {
  magicGalleryModal.addEventListener('click', function(e) {
    if (e.target === magicGalleryModal) {
      closeMagicGallery();
    }
  });
}

document.querySelectorAll('.gallery-filter-btn').forEach(function(btn) {
  btn.addEventListener('click', function() {
    document.querySelectorAll('.gallery-filter-btn').forEach(function(b) { b.classList.remove('active'); });
    btn.classList.add('active');
    renderMagicGallery(btn.dataset.filter);
  });
});

window.addEventListener('keydown', function(e) {
  if (e.key === 'Escape') {
    const modal = document.getElementById('magic-gallery-modal');
    if (modal && modal.style.display === 'flex') {
      closeMagicGallery();
    }
  }
});

window.openMagicGallery = openMagicGallery;
window.closeMagicGallery = closeMagicGallery;
