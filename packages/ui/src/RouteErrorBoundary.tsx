import { Component, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from './components'

/** Keep a failed lazy import/render from unmounting the entire desktop UI. */
export default class RouteErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    const assetFailure =
      /dynamically imported module|loading chunk|module script|preload css/i.test(
        error.message,
      )
    return (
      <section
        className="route-error desk-result"
        role="alert"
        aria-labelledby="route-error-title"
      >
        <Icon name="alert" />
        <p className="eyebrow">PHIÊN HỌC TẠM GIÁN ĐOẠN</p>
        <h1 id="route-error-title">Trang này chưa mở được.</h1>
        <p>
          {assetFailure
            ? 'Tài nguyên giao diện chưa tải được. Hãy tải lại ứng dụng; nếu vẫn lỗi, giải nén đầy đủ bản portable mới.'
            : 'Trang học gặp lỗi khi hiển thị. Bạn có thể tải lại hoặc quay về thư viện.'}
        </p>
        <div className="desk-actions">
          <button
            className="primary-button"
            onClick={() => {
              // A rejected React.lazy import stays rejected until the document reloads.
              // A fresh index URL also avoids reusing a cached index from an older build.
              const url = new URL(window.location.href)
              url.searchParams.set('_reload', String(Date.now()))
              window.location.replace(url.href)
            }}
          >
            <Icon name="refresh" /> Tải lại ứng dụng
          </button>
          <Link className="quiet-button" to="/">
            Về thư viện
          </Link>
        </div>
        <details>
          <summary>Chi tiết lỗi</summary>
          <pre>{error.message}</pre>
        </details>
      </section>
    )
  }
}
