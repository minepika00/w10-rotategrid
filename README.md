# 轉格！｜W10 Redis 個人小專題

《轉格！》是一款單人的方格記憶遊戲。玩家先記住亮格，等棋盤順時針轉 90°，再點出亮格的新位置。這個專題用 Redis 管理接下來要出的關卡，並儲存每關的作答結果。

## 玩法

1. 按下「開始遊戲」，記住 4×4 棋盤上的黃色格子。
2. 棋盤向右轉 90° 後，選出原本亮格移到的新位置，再送出答案。
3. 每選對一格得 1 分。起始有 2 條命，一關選錯就扣 1 條。關卡沒有上限，亮格會從 2 格逐漸增加到 6 格。
4. 生命歸零，或交卷後按「結束本局」，即可查看結算。按「下載 Redis 紀錄」可匯出本局的 JSON。

## Redis 怎麼用

| 功能 | 在遊戲中的用途 |
| --- | --- |
| Queue（佇列） | 用 `RPUSH` 把題目放到隊尾，開新關時用 `LPOP` 取出隊首。題目用完後再補三關。 |
| Streams（事件串流） | 交卷時用 `XADD` 記下原始亮格、正解、玩家選的格子、得分和生命，結算時用 `XRANGE` 依序讀回。 |
| Transactions（交易） | 用 `WATCH` 檢查目前關卡，再用交易一起寫入結果和清除本關狀態。同一關重複送出時，會讀回原有結果。 |

Python 負責隨機出題、算旋轉位置和判分。以 4×4 棋盤為例，列和欄從 0 數起，順時針旋轉後的位置是 `(欄, 3 − 列)`。左上角 `(0, 0)` 會移到右上角 `(0, 3)`。Flask 提供 API，瀏覽器負責顯示棋盤和接收點擊。

## 在 Windows 本機執行

使用 Python 與可連線的 Redis。解壓縮後，進入含有 `app.py` 的資料夾，在檔案總管的網址列輸入 `powershell` 並按 Enter。

```powershell
py -m pip install -r requirements.txt
$env:REDIS_URL = '在這裡填入自己的 Redis 連線網址'
py app.py
```

Redis Cloud 的連線網址從 `redis://` 或 `rediss://` 開始。啟動後在瀏覽器開啟 [本機遊戲](http://127.0.0.1:5051/)。部署到 Render 的步驟見 [DEPLOY.md](DEPLOY.md)。

## 主要檔案

- `app.py` 負責出題、判分、API 和 Redis 存取。
- `static/` 包含棋盤介面、樣式和遊戲互動。
- `render.yaml` 包含 Render 的啟動與部署設定。

參考資料 [Redis Lists](https://redis.io/docs/latest/develop/data-types/lists/) · [Redis Streams](https://redis.io/docs/latest/develop/data-types/streams/) · [Redis Transactions](https://redis.io/docs/latest/develop/interact/transactions/)
