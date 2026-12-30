import { useEffect, useState } from 'react'
import type { SetData } from '@zerotohero/shared'
import { api } from './api'

export type SetLoadState =
  | { status: 'loading' }
  | { status: 'ready'; set: SetData }
  | { status: 'notfound' }
  | { status: 'error' }

/** Tải một bộ học theo id, kèm trạng thái loading / lỗi / không tìm thấy. */
export function useSet(id: string | undefined): SetLoadState {
  const [state, setState] = useState<SetLoadState>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false
    setState({ status: 'loading' })

    if (!id) {
      setState({ status: 'notfound' })
      return
    }

    api
      .getSet(id)
      .then((data) => {
        if (cancelled) return
        setState(data ? { status: 'ready', set: data } : { status: 'notfound' })
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error' })
      })

    return () => {
      cancelled = true
    }
  }, [id])

  return state
}
