import type { ISetStore } from './setStore.js'
import { CapacitorSetStore } from './CapacitorSetStore.js'

/**
 * Factory tạo ISetStore thích hợp cho từng OS/runtime.
 *
 * - Capacitor native (Android/iOS): CapacitorSetStore (Preferences + localStorage fallback)
 * - WebView2: FileSetStore được khởi tạo riêng trong sidecar, UI dùng RPC.
 * - Web / fallback: CapacitorSetStore (localStorage)
 *
 */
export function createSetStore(): ISetStore {
  // Renderer/mobile storage; native filesystem access stays in the sidecar.
  // CapacitorSetStore tự xử lý fallback chain: Preferences (dynamic import) -> localStorage -> memory
  return new CapacitorSetStore()
}

/**
 * Async variant — giữ signature để tương lai có thể warm-up Preferences/Filesystem
 * trước khi trả store. Hiện tại chỉ forward tới sync factory.
 */
export async function createSetStoreAsync(): Promise<ISetStore> {
  return createSetStore()
}
