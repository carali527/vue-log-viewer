import './assets/main.css'
import { createApp, ref } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { GENERATOR_SOURCE_FACTORY } from './sources/sourceFactory'
import { DEFAULT_SSE_URL, SSE_CONNECTION, sseSourceFactory } from './sources/sseFactory'
import type { SseStatus } from './sources/sseSource'

const app = createApp(App)

app.use(createPinia())

// `?source=sse`：資料來自本機的 SSE 伺服器（npm run server），而不是瀏覽器裡的產生器。
const search = new URLSearchParams(location.search)
if (search.get('source') === 'sse') {
  const connection = ref<SseStatus | null>(null)
  const url = search.get('sseUrl') ?? DEFAULT_SSE_URL
  app.provide(
    GENERATOR_SOURCE_FACTORY,
    sseSourceFactory(url, (status) => {
      connection.value = status
    }),
  )
  app.provide(SSE_CONNECTION, connection)
}

app.mount('#app')
