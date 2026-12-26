// The side bar: small pictures of the pages, drawn only while they are in view, and the contents.
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'

const WIDTH = 128
const ARROW = '<svg viewBox="0 0 10 10"><path d="M3 1l4 4-4 4"/></svg>'

type Outline = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>

export class Thumbnails {
  #box: HTMLElement
  #go: (page: number) => void
  #document: PDFDocumentProxy | null = null
  #items: HTMLButtonElement[] = []
  #waiting = new Set<number>()
  #drawing: { page: number; task: RenderTask | null } | null = null
  #seen: IntersectionObserver
  #rotation = 0
  #current = 1

  constructor(box: HTMLElement, go: (page: number) => void) {
    this.#box = box
    this.#go = go
    this.#seen = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        const page = Number((target as HTMLElement).dataset.page)
        if (isIntersecting) this.#waiting.add(page)
        else {
          this.#waiting.delete(page)
          // Far out of view a picture only costs memory.
          target.querySelector('canvas')?.remove()
        }
      }
      void this.#draw()
    }, { root: box, rootMargin: '400px 0px' })
  }

  /** `size` is the first page's; the others take their own shape once drawn. */
  show(document_: PDFDocumentProxy | null, size = { width: 1, height: 1.4 }): void {
    this.#stop()
    this.#document = document_
    this.#rotation = 0
    this.#items = Array.from({ length: document_?.numPages ?? 0 }, (_, index) => {
      const button = document.createElement('button')
      button.dataset.page = String(index + 1)
      button.ariaLabel = `Page ${index + 1}`
      const paper = document.createElement('span')
      paper.style.aspectRatio = `${size.width} / ${size.height}`
      button.append(paper, String(index + 1))
      button.onclick = () => this.#go(index + 1)
      return button
    })
    this.#box.replaceChildren(...this.#items)
    for (const item of this.#items) this.#seen.observe(item)
    this.mark(1)
  }

  rotate(rotation: number): void {
    this.#stop()
    this.#rotation = rotation
    for (const item of this.#items) {
      item.querySelector('canvas')?.remove()
      this.#seen.observe(item)
    }
  }

  mark(page: number): void {
    this.#items[this.#current - 1]?.removeAttribute('aria-current')
    this.#current = page
    const item = this.#items[page - 1]
    if (!item) return
    item.setAttribute('aria-current', 'page')
    this.reveal()
  }

  reveal(): void {
    this.#items[this.#current - 1]?.scrollIntoView({ block: 'nearest' })
  }

  #stop(): void {
    this.#seen.disconnect()
    this.#waiting.clear()
    this.#drawing?.task?.cancel()
    this.#drawing = null
  }

  async #draw(): Promise<void> {
    while (!this.#drawing && this.#waiting.size) {
      const [page] = this.#waiting
      this.#waiting.delete(page)
      const paper = this.#items[page - 1]?.firstElementChild as HTMLElement | undefined
      if (!this.#document || !paper || paper.firstChild) continue
      const mine = (this.#drawing = { page, task: null as RenderTask | null })
      try {
        const proxy = await this.#document.getPage(page)
        if (this.#drawing !== mine) return
        const rotation = (proxy.rotate + this.#rotation) % 360
        const plain = proxy.getViewport({ scale: 1, rotation })
        const viewport = proxy.getViewport({ scale: (WIDTH * Math.min(devicePixelRatio, 2)) / plain.width, rotation })
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(viewport.width)
        canvas.height = Math.max(1, Math.round(viewport.height))
        mine.task = proxy.render({ canvas, viewport })
        await mine.task.promise
        if (this.#drawing !== mine) return
        paper.style.aspectRatio = `${plain.width} / ${plain.height}`
        paper.replaceChildren(canvas)
      } catch {
        // A page that cannot be drawn keeps its empty sheet; cancelled ones are asked again.
      } finally {
        if (this.#drawing === mine) this.#drawing = null
      }
    }
  }
}

export function outlineTree(items: Outline, go: (item: Outline[number]) => void): HTMLElement {
  if (!items?.length) return Object.assign(document.createElement('p'), { textContent: 'This document has no table of contents.' })
  const list = (entries: Outline, depth: number): HTMLElement => {
    const ul = document.createElement('ul')
    for (const entry of entries) {
      const li = document.createElement('li')
      const row = document.createElement('div')
      const fold = document.createElement('button')
      fold.className = 'fold'
      const name = document.createElement('button')
      name.className = 'go'
      name.textContent = entry.title.trim() || 'Untitled'
      name.onclick = () => go(entry)
      row.append(fold, name)
      li.append(row)
      if (entry.items.length) {
        fold.innerHTML = ARROW
        fold.title = fold.ariaLabel = 'Show or hide what is inside'
        // Deep levels are built when they are opened: some documents have thousands of entries.
        let inner: HTMLElement | null = null
        const open = (on: boolean) => {
          fold.ariaExpanded = String(on)
          if (on && !inner) li.append((inner = list(entry.items, depth + 1)))
          if (inner) inner.hidden = !on
        }
        open(depth === 0 && entries.length <= 30)
        fold.onclick = () => open(fold.ariaExpanded !== 'true')
      } else {
        fold.tabIndex = -1
        fold.ariaHidden = 'true'
      }
      ul.append(li)
    }
    return ul
  }
  return list(items, 0)
}
