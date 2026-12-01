import json
import os
import random
import re
import uuid

from flask import Flask, abort, jsonify, request
from redis import Redis
from redis.exceptions import RedisError, WatchError

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 4096
db = Redis.from_url(os.getenv("REDIS_URL", "redis://127.0.0.1:6379/0"),
                    decode_responses=True, socket_connect_timeout=3, socket_timeout=3)
TTL = 86400
SIZE = 4
ROUND_BATCH = 3
LIVES = 2


def key(sid):
    if not re.fullmatch(r"[0-9a-f]{32}", sid) or not db.exists(f"grid:{sid}:alive"):
        abort(404, description="這局已過期，請開始新局。")
    return f"grid:{sid}"


def rotated(cells):
    # Clockwise rotation: (row, column) → (column, 3 - row).
    return sorted((cell % SIZE) * SIZE + SIZE - 1 - cell // SIZE for cell in cells)


def make_rounds(first):
    rounds = []
    for number in range(first, first + ROUND_BATCH):
        count = min(6, number + 1, 4 + (number - 3) // 3)
        cells = sorted(random.sample(range(SIZE * SIZE), count))
        rounds.append(json.dumps({"round": number, "lit": cells}))
    return rounds


def start_round(base):
    queue, active, stream = (base + suffix for suffix in (":queue", ":active", ":stream"))
    while True:
        try:
            with db.pipeline() as pipe:
                pipe.watch(queue, active, stream)
                existing = pipe.get(active)
                if existing:
                    return json.loads(existing)
                latest = pipe.xrevrange(stream, count=1)
                last = json.loads(latest[0][1]["result"]) if latest else {}
                if last.get("lives") == 0:
                    return None
                upcoming = pipe.lindex(queue, 0)
                refill = make_rounds(last.get("round", 0) + 1) if upcoming is None else []
                if refill:
                    upcoming = refill[0]
                # Reserve exactly one round, including when the client retries.
                pipe.multi()
                if refill:
                    pipe.rpush(queue, *refill)
                    pipe.expire(queue, TTL)
                pipe.lpop(queue)
                pipe.expire(base + ":alive", TTL)
                pipe.set(active, upcoming, ex=TTL)
                pipe.execute()
                return json.loads(upcoming)
        except WatchError:
            continue


@app.errorhandler(RedisError)
def redis_unavailable(_):
    return jsonify(error="Redis 連線失敗，請確認服務已啟動。"), 503


@app.errorhandler(400)
@app.errorhandler(404)
@app.errorhandler(409)
def invalid(error):
    return jsonify(error=error.description), error.code


@app.get("/")
def homepage():
    return app.send_static_file("index.html")


@app.get("/health")
def health():
    return jsonify(redis=db.ping())


@app.post("/api/games")
def new_game():
    sid = uuid.uuid4().hex
    base = f"grid:{sid}"
    rounds = make_rounds(1)
    with db.pipeline() as pipe:
        pipe.set(base + ":alive", "1", ex=TTL)
        pipe.rpush(base + ":queue", *rounds)
        pipe.expire(base + ":queue", TTL)
        pipe.execute()
    return jsonify(game=sid)


@app.post("/api/games/<sid>/next")
def next_round(sid):
    base = key(sid)
    item = start_round(base)
    return jsonify(level=item, remaining=db.llen(base + ":queue"))


@app.post("/api/games/<sid>/answer")
def answer(sid):
    base = key(sid)
    active, stream = base + ":active", base + ":stream"
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        abort(400, description="請送出關卡與選取位置。")
    number, picks = payload.get("round"), payload.get("picks")
    if (type(number) is not int or not 1 <= number < 2**64 or not isinstance(picks, list)
            or any(type(p) is not int or not 0 <= p < 16 for p in picks)
            or not 2 <= len(picks) <= 6 or len(picks) != len(set(picks))):
        abort(400, description="請選滿本關要求的方格數。")
    while True:
        try:
            with db.pipeline() as pipe:
                pipe.watch(active, stream)
                previous = pipe.xrange(stream, min=f"{number}-0", max=f"{number}-0")
                if previous:
                    return jsonify(json.loads(previous[0][1]["result"]))
                current = json.loads(pipe.get(active) or "{}")
                if current.get("round") != number:
                    abort(409, description="這題尚未開始，請先抽取本關。")
                if len(picks) != len(current["lit"]):
                    abort(400, description="請選滿本關要求的方格數。")
                correct = rotated(current["lit"])
                hits = len(set(picks) & set(correct))
                last_entry = pipe.xrevrange(stream, count=1)
                last = json.loads(last_entry[0][1]["result"]) if last_entry else {}
                lives = last.get("lives", LIVES) - int(hits < len(correct))
                score = last.get("score", 0) + hits
                item = {"round": number, "original": current["lit"], "correct": correct,
                        "picks": sorted(picks), "hits": hits, "total": len(correct),
                        "lives": lives, "score": score}
                pipe.multi()
                pipe.xadd(stream, {"result": json.dumps(item)}, id=f"{number}-0")
                pipe.expire(stream, TTL)
                pipe.expire(base + ":alive", TTL)
                pipe.delete(active)
                pipe.execute()
                return jsonify(item)
        except WatchError:
            continue


@app.get("/api/games/<sid>/history")
def history(sid):
    base = key(sid)
    rows = [{"id": event_id, **json.loads(fields["result"])}
            for event_id, fields in db.xrange(base + ":stream")]
    return jsonify(game=sid, stream_key=base + ":stream", results=rows,
                   score=sum(row["hits"] for row in rows),
                   total=sum(row["total"] for row in rows), rounds_played=len(rows),
                   lives=rows[-1].get("lives", LIVES) if rows else LIVES)


if __name__ == "__main__":
    try:
        db.ping()
    except RedisError:
        raise SystemExit("Redis 連不上。先啟動 Redis 或設定 REDIS_URL，再執行 app.py。")
    app.run(host="127.0.0.1", port=5051)
