import { useLayoutEffect, useRef, type ReactNode, type ButtonHTMLAttributes } from 'react'
import { X, type LucideIcon } from 'lucide-react'
import { t, locale } from './i18n'

export function Icon({
  icon: Mark,
  label,
  active,
  size = 18,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: LucideIcon
  label: string
  active?: boolean
  size?: number
}) {
  return (
    <button
      type="button"
      title={t(label)}
      aria-label={t(label)}
      className={'icon ' + className + (active ? ' on' : '')}
      {...rest}
    >
      <Mark size={size} />
    </button>
  )
}
export function Dialog({
  title,
  children,
  close,
  width = 490,
  className,
}: {
  title: string
  children: ReactNode
  close?: () => void
  width?: number
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={t(title)}
      style={{ width }}
      onCancel={(e) => {
        e.preventDefault()
        close?.()
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const b = ref.current!.getBoundingClientRect()
          if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) close?.()
        }
      }}
    >
      <div className="dialog-head">
        <h2>{t(title)}</h2>
        {close && <Icon icon={X} label="关闭" onClick={close} />}
      </div>
      <div className="dialog-body">{children}</div>
    </dialog>
  )
}
export const shortDate = (date: number) =>
  new Date(date).toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
export function download(title: string, data: string, type = 'text/plain') {
  const bridge = window as Window & {
    OceraFiles?: { save: (title: string, data: string) => void }
    webkit?: {
      messageHandlers?: { oceraExport?: { postMessage: (payload: { title: string; data: string }) => void } }
    }
  }
  const name = title.replace(/[\\/:*?"<>|]/g, '_')
  if (bridge.OceraFiles) return bridge.OceraFiles.save(name, data)
  if (bridge.webkit?.messageHandlers?.oceraExport)
    return bridge.webkit.messageHandlers.oceraExport.postMessage({ title: name, data })
  const url = URL.createObjectURL(new Blob([data], { type: type + ';charset=utf-8' }))
  const a = document.createElement('a')
  a.download = title.replace(/[\\/:*?"<>|]/g, '_')
  a.href = url
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export function errorText(e: unknown) {
  if (!(e instanceof Error)) return '操作失败，请检查剩余存储空间。'
  return e.message === 'conflict' ? '另一个窗口已更新资料。请保留原文件并重新打开应用。' : e.message
}
