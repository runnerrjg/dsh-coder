/**
 * Minimal `monaco-editor` stand-in for DOM tests.
 *
 * `src/client/editor/monaco.ts` only needs a handful of entry points, and the
 * real package cannot boot without a browser worker. The DOM test redirects the
 * `monaco-editor` specifier here so the editor column can be driven under jsdom,
 * and reads `instances` to inspect what the component did.
 *
 * Models are cached per URI just like Monaco, which is what makes tab switching
 * cheap and is exactly the behaviour the editor test needs to observe.
 */

/** Every editor instance created, in order. */
export const instances = []

/** Every theme passed to `defineTheme`, in order. */
export const themes = []

/** Models by `uri.toString()`. */
const models = new Map()

/** File-URI shape good enough for `Uri.file`/`uri.toString`/`uri.path`. */
function uriFor(path) {
  const absolute = path.startsWith('/') ? path : `/${path}`
  return {
    scheme: 'file',
    path: absolute,
    toString: () => `file://${absolute}`,
  }
}

export const Uri = { file: uriFor, parse: uriFor }

function makeModel(text, language, uri) {
  let value = text
  const listeners = new Set()
  return {
    uri,
    language,
    getValue: () => value,
    /** Line/column slice, matching `model.getValueInRange(selection)`. */
    getValueInRange(range) {
      const lines = value.split('\n')
      const last = lines.length - 1
      const startLine = Math.min(Math.max(range.startLineNumber, 1), last + 1)
      const endLine = Math.min(Math.max(range.endLineNumber, 1), last + 1)
      const first = (lines[startLine - 1] ?? '').slice(range.startColumn - 1)
      if (startLine === endLine) return first.slice(0, range.endColumn - range.startColumn)
      const body = [first, ...lines.slice(startLine, endLine - 1), (lines[endLine - 1] ?? '').slice(0, range.endColumn - 1)]
      return body.join('\n')
    },
    setValue(next) {
      value = next
      for (const listener of [...listeners]) listener()
    },
    onDidChangeContent(listener) {
      listeners.add(listener)
      return { dispose: () => listeners.delete(listener) }
    },
    dispose() {
      models.delete(uri.toString())
    },
  }
}

/**
 * One line change between two texts: the differing run after their common
 * prefix and before their common suffix, encoded the way Monaco does (an empty
 * side is `end = 0`, `start` = the line before the range).
 */
function lineChanges(originalText, modifiedText) {
  const before = originalText.split('\n')
  const after = modifiedText.split('\n')
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1
  let endBefore = before.length - 1
  let endAfter = after.length - 1
  while (endBefore >= start && endAfter >= start && before[endBefore] === after[endAfter]) {
    endBefore -= 1
    endAfter -= 1
  }
  if (endBefore < start && endAfter < start) return []
  const replacesBefore = endBefore >= start
  const replacesAfter = endAfter >= start
  return [{
    originalStartLineNumber: replacesBefore ? start + 1 : start,
    originalEndLineNumber: replacesBefore ? endBefore + 1 : 0,
    modifiedStartLineNumber: replacesAfter ? start + 1 : start,
    modifiedEndLineNumber: replacesAfter ? endAfter + 1 : 0,
    charChanges: undefined,
  }]
}

export const editor = {
  create(container, options = {}) {
    let model = options.model ?? null
    let contentListener = null
    let selection = null
    const actions = []
    const disposeListeners = new Set()
    const instance = {
      container,
      options,
      actions,
      setModel(next) { model = next },
      getModel: () => model,
      /** The workbench re-applies the host's font through this entry point. */
      updateOptions(next) { Object.assign(instance.options, next) },
      onDidDispose(listener) {
        disposeListeners.add(listener)
        return { dispose: () => disposeListeners.delete(listener) }
      },
      getSelection: () => selection,
      setSelection(next) { selection = next },
      addAction(descriptor) {
        actions.push(descriptor)
        return { dispose() {} }
      },
      onDidChangeCursorPosition() { return { dispose() {} } },
      onDidChangeModelContent(listener) {
        contentListener = listener
        return { dispose() { contentListener = null } }
      },
      layout() {},
      dispose() {},
      /** Stand in for a user keystroke inside the editor. */
      emitContent() { contentListener?.() },
    }
    instances.push(instance)
    return instance
  },
  createModel(text, language, uri) {
    const model = makeModel(text, language, uri)
    models.set(uri.toString(), model)
    return model
  },
  getModel: uri => models.get(uri.toString()) ?? null,
  /** Ruler lanes, as the real enum exposes them. */
  OverviewRulerLane: { Left: 1, Center: 2, Right: 4, Full: 7 },
  /** Language changes land on the model, like the real editor. */
  setModelLanguage(model, language) { model.language = language },
  defineTheme(id, theme) { themes.push({ id, theme }) },
  setTheme() {},
  createDiffEditor(container, options = {}) {
    let models = { original: null, modified: null }
    const diffListeners = new Set()
    const zones = new Map()
    let nextZone = 1
    const modifiedEditor = {
      updateOptions() {},
      /** Zones render inside the container so the test can click them. */
      changeViewZones(change) {
        change({
          addZone(zone) {
            const id = `zone-${nextZone++}`
            zones.set(id, zone)
            container.append(zone.domNode)
            return id
          },
          removeZone(id) {
            zones.get(id)?.domNode.remove()
            zones.delete(id)
          },
        })
      },
    }
    const instance = {
      container,
      options,
      setModel(next) {
        models = next
        // Monaco computes the diff asynchronously; report it a tick later.
        queueMicrotask(() => { for (const listener of [...diffListeners]) listener() })
      },
      getModel: () => models.modified,
      getOriginalEditor: () => ({ updateOptions() {} }),
      getModifiedEditor: () => modifiedEditor,
      getLineChanges: () => (models.original === null || models.modified === null
        ? null
        : lineChanges(models.original.getValue(), models.modified.getValue())),
      onDidUpdateDiff(listener) {
        diffListeners.add(listener)
        return { dispose: () => diffListeners.delete(listener) }
      },
      onDidDispose() { return { dispose() {} } },
      dispose() {
        diffListeners.clear()
        for (const zone of zones.values()) zone.domNode.remove()
        zones.clear()
      },
    }
    return instance
  },
}

export default { Uri, editor }
