import { defineConfig, loadEnv, createLogger } from 'vite'
import vue from '@vitejs/plugin-vue'

const customLogger = createLogger()
const loggerError = customLogger.error

customLogger.error = (msg, options) => {
  // Ignora erros transitórios de desconexão/queda do WebSocket proxy no dev server
  const isWsSocketHangup =
    msg.includes('ws proxy error') &&
    (options?.error?.message?.includes('socket hang up') || (options?.error as any)?.code === 'ECONNRESET')

  if (isWsSocketHangup) {
    return
  }
  loggerError(msg, options)
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const backendTarget = env.VITE_GATEWAY_URL || env.GATEWAY_URL || 'http://127.0.0.1:2399'

  return {
    customLogger,
    optimizeDeps: {
      include: ['socket.io-client'],
    },
    plugins: [vue()],
    server: {
      // O HMR usa a origem/porta real do Vite; não fixe clientPort para 5173,
      // pois o Vite pode escolher outra porta quando a padrão já está ocupada.
      watch: {
        usePolling: true,
      },
      proxy: {
        '/api': {
          target: backendTarget,
          changeOrigin: true,
          secure: false,
          ws: true,
          configure: (proxy) => {
            proxy.on('error', (_err, _req, res) => {
              if (res && 'writeHead' in res && !res.headersSent) {
                res.writeHead(502, { 'Content-Type': 'text/plain' }).end()
              } else if (res && 'end' in res && !res.writableEnded) {
                res.end()
              }
            })
          },
        },
        '/uploads': {
          target: backendTarget,
          rewrite: (path) => `/api/erp-modelagem${path}`,
          changeOrigin: true,
          secure: false,
        },
      },
    },
  }
})
