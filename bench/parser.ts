/**
 * The Markdown parser of `engine/`, line for line in TypeScript. It is not part of the library.
 * The benchmark races it against the Blood version, and a test checks that both agree.
 */
import { OP, toBlocks, type Block } from '../src/engine/ops.ts'

const [NL, TAB, CR, SPACE] = [10, 9, 13, 32]
const [HASH, STAR, PLUS, DASH, DOT, COLON, LESS, MORE] = [35, 42, 43, 45, 46, 58, 60, 62]
const [BANG, DOUBLE, SINGLE, LEFT, RIGHT, OPEN, BACK, SHUT] = [33, 34, 39, 40, 41, 91, 92, 93]
const [AND, SEMI] = [38, 59]
const [CARET, LOW, TICK, PIPE, WAVE] = [94, 95, 96, 124, 126]

interface Line { from: number; to: number }
interface Place { quotes: number; cell: boolean; depth: number }
interface Marker { ordered: boolean; number: number; column: number; body: number; bodyColumn: number; bare: boolean }

const isBlank = (c: number) => c === SPACE || c === TAB || c === CR || c === NL
const isDigit = (c: number) => c >= 48 && c <= 57
const isAlnum = (c: number) => isDigit(c) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)
const isWord = (c: number) => c >= 128 || isAlnum(c)
const isPunctuation = (c: number) => c > 32 && c < 127 && !isAlnum(c)

class Parser {
  ops: number[] = []
  readonly t: string
  readonly live: boolean
  readonly end: number
  constructor(t: string, live: boolean, end: number) { this.t = t; this.live = live; this.end = end }

  at(i: number) { return this.t.charCodeAt(i) }
  find(from: number, to: number, c: string) { const i = this.t.indexOf(c, from); return i < 0 || i > to ? to : i }
  put(kind: number, value = 0, start = 0, end = 0) { this.ops.push(kind, value, start, end) }
  text(start: number, end: number) { if (end > start) this.put(OP.text, 0, start, end) }
  close() { this.put(OP.close) }
  run(at: number, to: number, c: number) { let i = at; while (i < to && this.at(i) === c) i++; return i - at }

  skipMargin(from: number, to: number, quotes: number) {
    let i = from
    while (i < to) {
      const c = this.at(i)
      if (c === SPACE || c === TAB) i++
      else if (c === MORE && quotes > 0) { i++; quotes-- } else break
    }
    return i
  }

  closeCode(from: number, to: number, n: number) {
    let i = from
    while (i < to) {
      i = this.find(i, to, '`')
      if (i >= to) break
      const m = this.run(i, to, TICK)
      if (m === n) return i
      i += m
    }
    return to
  }

  closeMark(from: number, to: number, c: number, want: number) {
    let i = from
    while (i < to) {
      const b = this.at(i)
      if (b === BACK) { i += 2; continue }
      if (b === TICK) {
        const n = this.run(i, to, TICK), end = this.closeCode(i + n, to, n)
        i = end < to ? end + n : i + n
        continue
      }
      if (b !== c) { i++; continue }
      const n = this.run(i, to, c), after = i + n
      const closes = i > from && !isBlank(this.at(i - 1)) && (c !== LOW || after >= to || !isWord(this.at(after)))
      if (closes && n === want) return i
      if (closes && n === 3 && want < 3) return after - want
      i = after
    }
    return to
  }

  closeLabel(from: number, to: number) {
    const stop = Math.min(to, from + 1000)
    let open = 1, i = from
    while (i < stop) {
      const c = this.at(i)
      if (c === BACK) { i += 2; continue }
      if (c === OPEN) open++
      if (c === SHUT && --open === 0) return i
      i++
    }
    return to
  }

  readAddress(from: number, to: number) {
    const stop = Math.min(to, from + 2000)
    let i = from
    while (i < stop && this.at(i) === SPACE) i++
    const angle = i < stop && this.at(i) === LESS
    if (angle) i++
    const start = i
    let open = 0
    while (i < stop) {
      const c = this.at(i)
      if (angle) { if (c === MORE || c === NL) break } else {
        if (isBlank(c)) break
        if (c === LEFT) open++
        if (c === RIGHT) { if (open === 0) break; open-- }
      }
      i++
    }
    const end = i
    if (angle) { if (i >= stop || this.at(i) !== MORE) return; i++ }
    while (i < stop && this.at(i) === SPACE) i++
    if (i < stop && (this.at(i) === DOUBLE || this.at(i) === SINGLE)) {
      i = this.find(i + 1, stop, this.t[i]!) + 1
      while (i < stop && this.at(i) === SPACE) i++
    }
    return i < stop && this.at(i) === RIGHT ? { start, end, after: i + 1 } : undefined
  }

  startsUrl(at: number, to: number) {
    return (this.t.startsWith('https://', at) && at + 8 <= to) || (this.t.startsWith('http://', at) && at + 7 <= to)
  }

  endOfUrl(at: number, to: number) {
    let i = at, opened = 0, closed = 0
    while (i < to) {
      const c = this.at(i)
      if (isBlank(c) || c === LESS || c === TICK) break
      if (c === LEFT) opened++
      if (c === RIGHT) closed++
      i++
    }
    while (i > at) {
      const c = this.at(i - 1)
      if (c === RIGHT && closed > opened) { closed--; i--; continue }
      if (isPunctuation(c) && !')/-=&#%+'.includes(this.t[i - 1]!)) { i--; continue }
      break
    }
    return i
  }

  putCode(start: number, end: number, cell: boolean) {
    let a = start, b = end
    if (b > a + 2 && this.at(a) === SPACE && this.at(b - 1) === SPACE) { a++; b-- }
    this.put(OP.code)
    if (cell) {
      for (let i = a; i + 1 < b; i++) if (this.at(i) === BACK && this.at(i + 1) === PIPE) { this.text(a, i); a = ++i }
    }
    this.text(a, b)
    this.close()
  }

  readCite(at: number, to: number) {
    let i = at + 1, n = 0
    if (i < to && this.at(i) === CARET) i++
    const first = i
    while (i < to && i < first + 3 && isDigit(this.at(i))) n = n * 10 + this.at(i++) - 48
    if (i === first || i >= to || this.at(i) !== SHUT) return
    if (i + 1 < to && this.at(i + 1) === LEFT) return
    return { n, after: i + 1 }
  }

  htmlBreak(at: number, to: number) {
    for (const tag of ['<br>', '<br/>', '<br />']) if (this.t.startsWith(tag, at) && at + tag.length <= to) return tag.length
    return 0
  }

  marks(n: number, c: number, from: number, to: number, place: Place) {
    if (c === WAVE) this.put(OP.struck)
    else { if (n >= 2) this.put(OP.strong); if (n !== 2) this.put(OP.emphasis) }
    this.inline(from, to, place)
    this.close()
    if (n === 3) this.close()
  }

  inline(from: number, to: number, place: Place) {
    const live = this.live && to === this.end
    const inner = { ...place, depth: place.depth + 1 }, deep = place.depth >= 16
    let at = from, run = from
    const lostStar = [false, false, false, false], lostLine = [false, false, false, false]
    let lostWave = false
    const lostCode = new Set<number>()
    while (at < to) {
      const c = this.at(at)
      if (c === BACK) {
        if (at + 1 >= to) {
          if (live) { this.text(run, at); return }
          at++
        } else if (this.at(at + 1) === NL) {
          this.text(run, at)
          this.put(OP.break)
          run = at = this.skipMargin(at + 2, to, place.quotes)
        } else if (isPunctuation(this.at(at + 1))) {
          this.text(run, at)
          run = at + 1
          at += 2
        } else at++
      } else if (c === NL) {
        let end = at
        while (end > run && (this.at(end - 1) === SPACE || this.at(end - 1) === CR)) end--
        if (at - end >= 2 && this.at(at - 1) === SPACE) { this.text(run, end); this.put(OP.break) } else this.text(run, at + 1)
        run = at = this.skipMargin(at + 1, to, place.quotes)
      } else if (c === TICK) {
        const n = this.run(at, to, TICK)
        const end = lostCode.has(n) ? to : this.closeCode(at + n, to, n)
        if (end < to) {
          this.text(run, at)
          this.putCode(at + n, end, place.cell)
          run = at = end + n
        } else if (live) {
          this.text(run, at)
          let stop = to
          while (stop > at + n && this.at(stop - 1) === TICK) stop--
          if (stop > at + n) this.putCode(at + n, stop, place.cell)
          return
        } else { lostCode.add(n); at += n }
      } else if ((c === STAR || c === LOW || c === WAVE) && !deep) {
        const n = this.run(at, to, c), after = at + n
        if (after >= to) {
          if (live) { this.text(run, at); return }
          at = after
          continue
        }
        const glued = at > from && isWord(this.at(at - 1))
        const fits = c === WAVE ? n === 2 : n <= 3
        if (!fits || isBlank(this.at(after)) || (c === LOW && glued)) { at = after; continue }
        const lost = c === STAR ? lostStar[n] : c === LOW ? lostLine[n] : lostWave
        const end = lost ? to : this.closeMark(after, to, c, n)
        if (end < to) {
          this.text(run, at)
          this.marks(n, c, after, end, inner)
          run = at = end + n
        } else if (live && !glued) {
          this.text(run, at)
          this.marks(n, c, after, to, inner)
          return
        } else {
          if (c === STAR) lostStar[n] = true; else if (c === LOW) lostLine[n] = true; else lostWave = true
          at = after
        }
      } else if (c === OPEN || (c === BANG && at + 1 < to && this.at(at + 1) === OPEN)) {
        const open = c === BANG ? at + 1 : at
        if (c === OPEN) {
          const cite = this.readCite(at, to)
          if (cite) { this.text(run, at); this.put(OP.cite, cite.n, at, cite.after); run = at = cite.after; continue }
        }
        if (deep) { at = open + 1; continue }
        const shut = this.closeLabel(open + 1, to)
        if (shut >= to) {
          if (live && to - open <= 1000) {
            this.text(run, at)
            let digits = open + 1
            while (digits < to && (isDigit(this.at(digits)) || this.at(digits) === CARET)) digits++
            if (digits >= to) return
            run = at = open + 1
          } else at = open + 1
          continue
        }
        if (shut + 1 < to && this.at(shut + 1) === LEFT) {
          const address = this.readAddress(shut + 2, to)
          if (address) {
            this.text(run, at)
            this.put(OP.link, 1, address.start, address.end)
            if (shut === open + 1) this.text(address.start, address.end); else this.inline(open + 1, shut, inner)
            this.close()
            run = at = address.after
            continue
          }
          if (live && to - shut <= 2000 && this.find(shut, to, '\n') >= to) {
            this.text(run, at)
            this.inline(open + 1, shut, inner)
            return
          }
        } else if (live && shut + 1 >= to) {
          this.text(run, at)
          this.inline(open + 1, shut, inner)
          return
        }
        at = open + 1
      } else if (c === LESS) {
        const br = this.htmlBreak(at, to)
        if (br > 0) { this.text(run, at); this.put(OP.break); run = at += br } else if (this.startsUrl(at + 1, to)) {
          let end = at + 1
          while (end < to && !isBlank(this.at(end)) && this.at(end) !== MORE) end++
          if (end < to && this.at(end) === MORE) {
            this.text(run, at)
            this.put(OP.link, 0, at + 1, end)
            this.text(at + 1, end)
            this.close()
            run = at = end + 1
          } else at++
        } else at++
      } else if (c === 104 && (at === from || !isWord(this.at(at - 1))) && this.startsUrl(at, to)) {
        const end = this.endOfUrl(at, to)
        if (end > at + 8) {
          this.text(run, at)
          this.put(OP.link, 0, at, end)
          this.text(at, end)
          this.close()
          run = end
        }
        at = Math.max(end, at + 1)
      } else if (c === AND) {
        const end = this.pastEntity(at, to)
        if (end === 1 && live) { this.text(run, at); return }
        if (end > 1) { this.text(run, at); this.put(OP.entity, 0, at, end); run = at = end } else at++
      } else at++
    }
    this.text(run, to)
  }

  pastEntity(at: number, to: number) {
    let i = at + 1
    while (i < to && i < at + 12 && (isAlnum(this.at(i)) || this.at(i) === HASH)) i++
    if (i >= to) return 1
    return this.at(i) === SEMI && i > at + 1 ? i + 1 : 0
  }

  start(line: Line) {
    let at = line.from, column = 0
    while (at < line.to) {
      const c = this.at(at)
      if (c === SPACE) column++; else if (c === TAB) column += 4 - column % 4; else break
      at++
    }
    return { at, column }
  }

  empty(line: Line) { return this.start(line).at >= line.to }

  lines(): Line[] {
    const lines: Line[] = [], n = this.t.length
    for (let at = 0; at < n;) {
      const next = this.find(at, n, '\n')
      lines.push({ from: at, to: next > at && this.at(next - 1) === CR ? next - 1 : next })
      at = next + 1
    }
    return lines
  }

  readFence(line: Line) {
    const s = this.start(line)
    if (s.at >= line.to) return
    const mark = this.at(s.at)
    if (mark !== TICK && mark !== WAVE) return
    const count = this.run(s.at, line.to, mark)
    if (count < 3) return
    const info = s.at + count
    if (mark === TICK && this.find(info, line.to, '`') < line.to) return
    return { mark, count, column: s.column, info }
  }

  headingLevel(line: Line) {
    const s = this.start(line), n = this.run(s.at, line.to, HASH)
    return n > 0 && n <= 6 && (s.at + n >= line.to || isBlank(this.at(s.at + n))) ? n : 0
  }

  isRule(line: Line) {
    const s = this.start(line)
    if (s.at >= line.to) return false
    const mark = this.at(s.at)
    if (mark !== DASH && mark !== STAR && mark !== LOW) return false
    let n = 0
    for (let i = s.at; i < line.to; i++) if (this.at(i) === mark) n++; else if (!isBlank(this.at(i))) return false
    return n >= 3
  }

  readMarker(line: Line): Marker | undefined {
    const s = this.start(line)
    if (s.at >= line.to) return
    let i = s.at, ordered = false, number = 0
    const c = this.at(i)
    if (c === DASH || c === STAR || c === PLUS) i++; else {
      while (i < line.to && i < s.at + 9 && isDigit(this.at(i))) number = number * 10 + this.at(i++) - 48
      if (i === s.at || i >= line.to || (this.at(i) !== DOT && this.at(i) !== RIGHT)) return
      ordered = true
      i++
    }
    if (i < line.to && !isBlank(this.at(i))) return
    if (this.isRule(line)) return
    const width = i - s.at
    let gap = 0
    while (i + gap < line.to && gap < 4 && isBlank(this.at(i + gap))) gap++
    const bare = this.empty({ from: i, to: line.to })
    if (bare || gap === 0) gap = Math.min(1, line.to - i)
    return { ordered, number, column: s.column, body: i + gap, bodyColumn: s.column + width + Math.max(gap, 1), bare }
  }

  trimmed(from: number, to: number): Line {
    while (from < to && isBlank(this.at(from))) from++
    while (to > from && isBlank(this.at(to - 1))) to--
    return { from, to }
  }

  readCells(line: Line) {
    const cells: Line[] = []
    let i = this.start(line).at, to = line.to
    while (to > i && isBlank(this.at(to - 1))) to--
    if (i < to && this.at(i) === PIPE) i++
    let from = i
    while (i < to) {
      if (this.at(i) === BACK) { i += 2; continue }
      if (this.at(i) === PIPE) { cells.push(this.trimmed(from, i)); from = i + 1 }
      i++
    }
    if (from < to) cells.push(this.trimmed(from, to))
    return cells
  }

  readColumns(line: Line): number[] | undefined {
    let pipe = false
    for (let i = line.from; i < line.to; i++) {
      const c = this.at(i)
      if (c === PIPE) pipe = true; else if (c !== DASH && c !== COLON && !isBlank(c)) return
    }
    if (!pipe) return
    const columns: number[] = []
    for (const cell of this.readCells(line)) {
      if (cell.from >= cell.to) return
      const left = this.at(cell.from) === COLON, right = this.at(cell.to - 1) === COLON
      let dashes = false
      for (let i = cell.from; i < cell.to; i++) {
        if (this.at(i) === DASH) dashes = true
        else if (this.at(i) !== COLON || (i !== cell.from && i !== cell.to - 1)) return
      }
      if (!dashes) return
      columns.push(left && right ? 2 : right ? 3 : left ? 1 : 0)
    }
    return columns.length ? columns : undefined
  }

  hasPipe(line: Line) { return this.find(line.from, line.to, '|') < line.to }

  held(line: Line) {
    if (!this.live || line.to !== this.t.length) return false
    const s = this.start(line)
    if (s.at >= line.to) return false
    let digits = s.at
    while (digits < line.to && isDigit(this.at(digits))) digits++
    if (digits > s.at) {
      return digits - s.at <= 9 && (digits === line.to
        || (digits + 1 === line.to && (this.at(digits) === DOT || this.at(digits) === RIGHT)))
    }
    for (let i = s.at; i < line.to; i++) if (!'#`~*_-+>|: \t\r\n'.includes(this.t[i]!)) return false
    return true
  }

  readTable(lines: Line[], i: number): number[] | undefined {
    const line = lines[i]!
    if (!this.hasPipe(line)) return
    if (i + 1 < lines.length && !this.held(lines[i + 1]!)) {
      const columns = this.readColumns(lines[i + 1]!)
      return columns && this.readCells(line).length === columns.length ? columns : undefined
    }
    const first = this.start(line).at
    return this.live && first < line.to && this.at(first) === PIPE && !this.held(line)
      && (i + 1 < lines.length || line.to >= this.end) ? [] : undefined
  }

  interrupts(lines: Line[], i: number): boolean {
    const line = lines[i]!, s = this.start(line)
    if (s.at >= line.to || this.at(s.at) === MORE) return true
    if (this.headingLevel(line) > 0 || this.isRule(line) || this.readFence(line)) return true
    const m = this.readMarker(line)
    if (m) return !m.bare && (!m.ordered || m.number === 1)
    return this.readTable(lines, i) !== undefined
  }

  dedent(line: Line, columns: number): Line {
    let at = line.from, column = 0
    while (at < line.to && column < columns) {
      const c = this.at(at)
      if (c === SPACE) column++; else if (c === TAB) column += 4 - column % 4; else break
      at++
    }
    return { from: at, to: line.to }
  }

  list(lines: Line[], i: number, first: Marker, place: Place) {
    const opener = this.ops.length
    this.put(first.ordered ? OP.numbers : OP.bullets)
    let at = i, loose = false, marker: Marker | undefined = first
    while (marker) {
      const body: Line[] = [{ from: marker.body, to: lines[at]!.to }]
      const inside = Math.min(marker.bodyColumn, marker.column + 2)
      let next: Marker | undefined, gap = false
      at++
      while (at < lines.length) {
        const line = lines[at]!, s = this.start(line)
        if (s.at >= line.to) { gap = true; at++; continue }
        if (this.held(line) && s.column < inside) { at++; continue }
        if (s.column >= inside) {
          if (gap) { body.push({ from: line.from, to: line.from }); loose = true; gap = false }
          body.push(this.dedent(line, marker.bodyColumn))
          at++
          continue
        }
        const m = this.readMarker(line)
        if (m) {
          if (m.ordered === first.ordered) { if (gap) loose = true; next = m }
          break
        }
        if (gap || this.interrupts(lines, at)) break
        body.push(line)
        at++
      }
      const head = body[0]!
      let task = 0
      if (head.to >= head.from + 3 && this.at(head.from) === OPEN && this.at(head.from + 2) === SHUT
        && (head.to === head.from + 3 || isBlank(this.at(head.from + 3)))) {
        const c = this.at(head.from + 1)
        if (c === SPACE) task = 1; else if (c === 120 || c === 88) task = 2
        if (task > 0) body[0] = { from: Math.min(head.from + 4, head.to), to: head.to }
      }
      this.put(OP.item, task)
      this.blocks(body, false, { ...place, depth: place.depth + 1 })
      this.close()
      marker = next
    }
    this.ops[opener + 1] = (first.ordered ? first.number * 2 : 0) + (loose ? 1 : 0)
    this.close()
    return at
  }

  codeBlock(lines: Line[], i: number, fence: NonNullable<ReturnType<Parser['readFence']>>) {
    const info = this.trimmed(fence.info, lines[i]!.to), opener = this.ops.length, length = this.t.length
    this.put(OP.codeBlock, 0, info.from, info.to)
    let at = i + 1, from = 0, to = 0
    while (at < lines.length) {
      const line = lines[at]!, s = this.start(line), n = this.run(s.at, line.to, fence.mark)
      if (n > 0 && s.at + n + this.run(s.at + n, line.to, SPACE) >= line.to) {
        if (n >= fence.count) { this.ops[opener + 1] = 1; at++; break }
        if (this.live && line.to === length) { at++; break }
      }
      const code = this.dedent(line, fence.column), end = Math.min(line.to + 1, length)
      if (!(code.from === to && to > from)) { this.text(from, to); from = code.from }
      to = end
      at++
    }
    this.text(from, to)
    this.close()
    return at
  }

  tableRow(line: Line, columns: number[], header: boolean, place: Place) {
    const cells = this.readCells(line), width = columns.length || cells.length
    this.put(OP.row, header ? 1 : 0)
    for (let k = 0; k < width; k++) {
      this.put(OP.cell, columns[k] ?? 0)
      const cell = cells[k]
      if (cell) this.inline(cell.from, cell.to, { ...place, cell: true, depth: 0 })
      this.close()
    }
    this.close()
  }

  blocks(lines: Line[], top: boolean, place: Place) {
    let i = 0
    while (i < lines.length) {
      const line = lines[i]!, s = this.start(line)
      if (s.at >= line.to || this.held(line)) { i++; continue }
      if (top) this.put(OP.block, 0, line.from)
      const nested = place.depth < 12, level = this.headingLevel(line), text = { ...place, depth: 0 }
      const fence = this.readFence(line)
      let marker: Marker | undefined, columns: number[] | undefined
      if (fence) i = this.codeBlock(lines, i, fence)
      else if (level > 0) {
        let body = this.trimmed(s.at + level, line.to), end = body.to
        while (end > body.from && this.at(end - 1) === HASH) end--
        if (end < body.to && (end === body.from || isBlank(this.at(end - 1)))) body = this.trimmed(body.from, end)
        this.put(OP.heading, level)
        this.inline(body.from, body.to, text)
        this.close()
        i++
      } else if (this.isRule(line)) { this.put(OP.rule); i++ } else if (nested && this.at(s.at) === MORE) {
        const body: Line[] = []
        for (; i < lines.length; i++) {
          const l = lines[i]!, q = this.start(l)
          if (q.at >= l.to) break
          if (this.at(q.at) === MORE) {
            let from = q.at + 1
            if (from < l.to && this.at(from) === SPACE) from++
            body.push({ from, to: l.to })
          } else {
            if (this.interrupts(lines, i) || this.empty(body.at(-1)!)) break
            body.push(l)
          }
        }
        this.put(OP.quote)
        this.blocks(body, false, { quotes: place.quotes + 1, cell: false, depth: place.depth + 1 })
        this.close()
      } else if (nested && (marker = this.readMarker(line))) i = this.list(lines, i, marker, place)
      else if ((columns = this.readTable(lines, i))) {
        this.put(OP.table)
        this.tableRow(line, columns, true, place)
        for (i += 2; i < lines.length && this.hasPipe(lines[i]!) && !this.held(lines[i]!); i++) this.tableRow(lines[i]!, columns, false, place)
        this.close()
      } else {
        let end = line.to
        for (i++; i < lines.length && !this.held(lines[i]!) && !this.interrupts(lines, i); i++) end = lines[i]!.to
        this.put(OP.paragraph)
        this.inline(s.at, this.trimmed(s.at, end).to, text)
        this.close()
      }
      if (top) this.close()
    }
  }
}

/** The same interface as `MarkdownStream` in the library. */
export class TypeScriptStream {
  /** Only what is not settled yet. */
  #rest = ''
  #settled: Block[] = []

  push(more: string, done = false): Block[] {
    const t = this.#rest + more, length = t.length
    let end = length, breaks = 0
    while (end > 0 && isBlank(t.charCodeAt(end - 1))) if (t.charCodeAt(--end) === NL) breaks++
    if (breaks > 1) end = length
    const parser = new Parser(t, !done, end)
    parser.blocks(parser.lines(), true, { quotes: 0, cell: false, depth: 0 })
    const ops = parser.ops
    let keep = 0, ends = 0, at = length
    for (let k = ops.length - 4; k >= 0; k -= 4) {
      if (ops[k] !== OP.block) continue
      const start = ops[k + 2]!
      while (at > start && ends < 2) if (t.charCodeAt(--at) === NL) ends++
      if (ends >= 2 || done) { keep = done ? length : start; break }
    }
    for (let k = 0; k < ops.length; k += 4) if (ops[k] === OP.block) ops[k + 1] = ops[k + 2]! < keep ? 1 : 0
    const fresh = toBlocks(ops, t)
    const all = [...this.#settled, ...fresh]
    this.#settled.push(...fresh.filter(b => b.settled))
    this.#rest = t.slice(keep)
    return all
  }
}
