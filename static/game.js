"use strict";
const el = id => document.getElementById(id);
const board = el("board"), primary = el("primary"), restart = el("restart");
const endRun = el("end-run");
const cells = [];
let game, level, selection = new Set(), report, phase = "idle", timer, busy = false;
const position = i => `${String.fromCharCode(65 + Math.floor(i / 4))}${i % 4 + 1}`;
const label = places => places.map(position).join("、");
const message = text => el("message").textContent = text;
const route = suffix => `/api/games/${game}/${suffix}`;

async function call(path, method = "GET", body) {
  const res = await fetch(path, {method, headers: {"Content-Type":"application/json"},
    body: body === undefined ? undefined : JSON.stringify(body)});
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "操作失敗，請重試。");
  return data;
}
function paint({lit=[], picked=[], correct=null} = {}) {
  cells.forEach((cell, i) => {
    cell.className = "cell";
    cell.textContent = "";
    cell.setAttribute("aria-disabled", String(phase !== "pick"));
    cell.setAttribute("aria-pressed", String(picked.includes(i)));
    if (lit.includes(i)) {cell.classList.add("lit"); cell.textContent = "◆";}
    if (picked.includes(i)) {cell.classList.add("picked"); cell.textContent = correct ? "✓" : "●";}
    if (correct && correct.includes(i) && !picked.includes(i)) {
      cell.classList.add("missed"); cell.textContent = "◇";
    }
    if (correct && !correct.includes(i) && picked.includes(i)) {
      cell.classList.add("wrong"); cell.textContent = "×";
    }
  });
}
for (let i=0; i<16; i++) {
  const cell = document.createElement("button");
  cell.type="button";
  cell.setAttribute("aria-label",position(i));
  cell.onclick = () => {
    if (phase !== "pick" || busy) return;
    if (selection.has(i)) selection.delete(i);
    else if (selection.size < level.lit.length) selection.add(i);
    paint({picked:[...selection]});
    primary.disabled = selection.size !== level.lit.length;
    message(`點出轉動後的亮格位置。已選 ${selection.size}／${level.lit.length} 格。`);
  };
  board.append(cell);
  cells.push(cell);
}
function showRound(item, left) {
  board.classList.remove("turned");
  endRun.hidden = true;
  level = item;
  selection = new Set();
  phase = "memorize";
  el("round").textContent = `第 ${item.round} 關`;
  el("queue").textContent = `佇列預備 ${left} 關`;
  primary.textContent = "送出答案";
  primary.disabled = true;
  restart.hidden = false;
  paint({lit:item.lit});
  message(`記住這 ${item.lit.length} 個亮格。`);
  timer = setTimeout(() => {
    paint();
    board.classList.add("spin");
    message("棋盤向右轉了 90°。");
    timer = setTimeout(() => {
      board.classList.remove("spin");
      board.classList.add("turned");
      phase = "pick";
      paint();
      message(`點出轉動後的 ${item.lit.length} 個位置，選滿後送出。`);
    },430);
  },2200);
}
async function next() {
  const {level:item, remaining} = await call(route("next"),"POST");
  if (item) showRound(item, remaining);
  else await finish();
}
function addRow(row) {
  const div = document.createElement("div");
  div.className="result";
  const title = document.createElement("strong");
  title.textContent = `第 ${row.round} 關　${row.hits}／${row.total}　剩 ${row.lives} 命`;
  const detail = document.createElement("p");
  detail.textContent = `原本 ${label(row.original)} → 正解 ${label(row.correct)} ｜你選 ${label(row.picks)}`;
  div.append(title,detail);
  el("rows").append(div);
}
function updateScore(lives, score) {
  el("lives").textContent = `生命 ${lives}／2`;
  el("points").textContent = `得分 ${score}`;
}
async function finish() {
  report = await call(route("history"));
  phase = "done";
  endRun.hidden = true;
  primary.textContent = "再玩一局";
  el("history").hidden = false;
  el("score").textContent = `${report.score} 分 · 已作答 ${report.rounds_played} 關`;
  el("rows").replaceChildren();
  report.results.forEach(addRow);
  updateScore(report.lives, report.score);
  message(report.lives === 0 ? "生命用完了。下方是從 Redis 讀回的作答紀錄。" : "本局已結算。下方是從 Redis 讀回的逐關結果。");
}
async function begin() {
  clearTimeout(timer);
  board.classList.remove("spin","turned");
  const {game:sid} = await call("/api/games","POST");
  game = sid;
  endRun.hidden = true;
  updateScore(2, 0);
  el("history").hidden = true;
  phase = "next";
  await next();
}
async function action(mode="play") {
  if (busy) return;
  busy = true;
  const forceNew = mode === "restart";
  const before = phase;
  primary.disabled = true;
  restart.disabled = true;
  endRun.disabled = true;
  try {
    if (mode === "finish") await finish();
    else if (forceNew || phase === "idle" || phase === "done") await begin();
    else if (phase === "next") await next();
    else if (phase === "pick") {
      const item = await call(route("answer"),"POST",{round:level.round,picks:[...selection]});
      phase = "next";
      paint({picked:item.picks,correct:item.correct});
      updateScore(item.lives, item.score);
      const penalty = item.hits < item.total ? "，扣 1 命" : "，全對";
      message(`本關 +${item.hits} 分${penalty}。✓ 命中　◇ 漏掉　× 選錯`);
      endRun.hidden = item.lives === 0;
      primary.textContent = item.lives === 0 ? "看本局結果" : "抽下一關";
    }
  } catch (error) {
    if (phase === "memorize" && (forceNew || before === "memorize")) {
      phase = "next";
      primary.textContent = "重試本關";
    }
    message(error.message);
  } finally {
    busy = false;
    primary.disabled = phase === "memorize" || (phase === "pick" && selection.size !== level.lit.length);
    restart.disabled = false;
    endRun.disabled = false;
  }
}
primary.onclick = () => action();
restart.onclick = () => action("restart");
endRun.onclick = () => action("finish");
el("download").onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "redis-grid-match.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
};
paint({lit:[0]});
