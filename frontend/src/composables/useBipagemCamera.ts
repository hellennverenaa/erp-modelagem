import { devWarn } from '../utils/devLog'
import { nextTick, onUnmounted, ref } from 'vue'

export function useBipagemCamera(params: {
  readerElementId?: string
  onScanSuccess: (decodedText: string) => void
}) {
  const readerId = params.readerElementId || 'qr-reader-camera'
  const showCameraModal = ref(false)
  const cameraError = ref('')
  const isCameraActive = ref(false)
  let html5QrcodeScanner: import('html5-qrcode').Html5Qrcode | null = null

  async function fecharCameraModal() {
    if (html5QrcodeScanner && isCameraActive.value) {
      try {
        await html5QrcodeScanner.stop()
        html5QrcodeScanner.clear()
      } catch (err) {
        devWarn('Erro ao encerrar câmera:', err)
      }
    }
    html5QrcodeScanner = null
    isCameraActive.value = false
    showCameraModal.value = false
    cameraError.value = ''
  }

  async function abrirCameraModal() {
    showCameraModal.value = true
    cameraError.value = ''
    isCameraActive.value = false

    await nextTick()

    try {
      const { Html5Qrcode } = await import('html5-qrcode')
      html5QrcodeScanner = new Html5Qrcode(readerId)
      isCameraActive.value = true

      await html5QrcodeScanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        (decodedText) => {
          params.onScanSuccess(decodedText.trim())
          void fecharCameraModal()
        },
        () => {
          // Erro silencioso por quadro sem leitura válida
        }
      )
    } catch (err: any) {
      isCameraActive.value = false
      cameraError.value = err?.message?.includes('Permission')
        ? 'Permissão de câmera negada no navegador. Libere o acesso e tente novamente.'
        : 'Não foi possível acessar a câmera do dispositivo.'
    }
  }

  onUnmounted(() => {
    void fecharCameraModal()
  })

  return {
    readerId,
    showCameraModal,
    cameraError,
    isCameraActive,
    abrirCameraModal,
    fecharCameraModal,
  }
}
