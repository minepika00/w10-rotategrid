# 公開部署《轉格！》

1. 解壓縮。把 w10-grid 內的檔案放到 GitHub 儲存庫根目錄。確認在 GitHub 的第一層就看得到 app.py 和 render.yaml。
2. 在 Render Dashboard 選 New → Blueprint，選取該 GitHub 儲存庫。
3. 在 REDIS_URL 欄位貼 Redis Cloud 連線網址，從 redis:// 或 rediss:// 開始。剛從 Redis 取得的指令如果以 redis-cli -u 開頭，只使用後面的網址。
4. 選擇部署。看到 Live 後，開 Render 上方顯示的 onrender.com 網址。點一次「開始遊戲」確認亮格，再把成功的公開網址放進 TXT 和作業信。

REDIS_URL 只填在 Render，提交的 ZIP、GitHub、錄影及簡報都請保持沒有憑證。
如果你曾將密碼貼到聊天，請到 Redis Cloud 更換，並以新連線網址設定 Render。

若使用手動 Web Service，設定如下。
- Runtime：Python 3
- Build Command：pip install -r requirements.txt
- Start Command：gunicorn --bind "0.0.0.0:$PORT" app:app
- 環境變數：REDIS_URL

官方說明
https://render.com/docs/deploy-flask
https://render.com/docs/blueprint-spec
