import { ref } from 'vue'

export type ColorScheme = 'light' | 'dark'

const KEY = 'omnidesk-color-scheme'

function readStored(): ColorScheme {
  try {
    const value = localStorage.getItem(KEY)
    if (value === 'dark' || value === 'light') return value
  } catch {
    /* sin acceso a localStorage */
  }
  return 'light'
}

function apply(scheme: ColorScheme): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.theme = scheme
}

const scheme = ref<ColorScheme>(readStored())
apply(scheme.value)

type WithTransition = Document & { startViewTransition?: (cb: () => void) => unknown }

/** Cambia el tema con revelado circular desde (x, y); sin soporte, cambia directo. */
export function useTheme() {
  function setScheme(next: ColorScheme, origin?: { x: number; y: number }): void {
    const update = () => {
      scheme.value = next
      apply(next)
      try {
        localStorage.setItem(KEY, next)
      } catch {
        /* ignorar */
      }
    }

    const doc = document as WithTransition
    if (origin) {
      const root = document.documentElement
      root.style.setProperty('--theme-toggle-x', `${origin.x}px`)
      root.style.setProperty('--theme-toggle-y', `${origin.y}px`)
    }

    if (typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(update)
    } else {
      update()
    }
  }

  function toggle(e?: MouseEvent): void {
    let origin: { x: number; y: number } | undefined
    if (e) {
      if (e.clientX !== 0 || e.clientY !== 0) {
        origin = { x: e.clientX, y: e.clientY }
      } else if (e.currentTarget instanceof HTMLElement) {
        const r = e.currentTarget.getBoundingClientRect()
        origin = { x: r.left + r.width / 2, y: r.top + r.height / 2 }
      }
    }
    setScheme(scheme.value === 'dark' ? 'light' : 'dark', origin)
  }

  return { scheme, setScheme, toggle }
}
