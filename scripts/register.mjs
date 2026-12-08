// 註冊 scripts/resolve.mjs。npm run bench:micro 與 npm run server 透過 `node --import` 載入這個檔案。

import { register } from 'node:module'

register('./resolve.mjs', import.meta.url)
