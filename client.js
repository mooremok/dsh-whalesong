window.__ModuleLoader__.load({
  // Must equal package.json's "name": the loader keys this bundle by package name.
  id: 'dsh-whalesong',
  factory(require) {
    'use strict'

    const React = require('react')
    const h = React.createElement

    /** Dictionary namespace owned by this plugin. */
    const NS = 'dsh.whalesong'
    /** Browser-local preferences (enabled, volume, chosen sound). */
    const PREFS_KEY = 'dsh.whalesong.prefs.v1'
    /** IndexedDB database and store that hold the uploaded audio blob. */
    const DB_NAME = 'dsh-whalesong'
    const DB_STORE = 'audio'
    const RECORD_KEY = 'custom'
    /** Upper bound for an uploaded file and its decoded duration. */
    const MAX_BYTES = 10 * 1024 * 1024
    const MAX_SECONDS = 30

    // ---------------------------------------------------------------------
    // Copy
    // ---------------------------------------------------------------------

    const zhDict = {
      title: '提示音设置',
      intro: '每当一次对话结束——DSH 从“运行中”回到“空闲”——就播放提示音。',
      enabled: '启用提示音',
      enabledHint: '关闭后，对话结束不再播放任何声音。',
      volume: '音量',
      volumeHint: '只影响提示音本身。',
      sound: '提示音',
      whale: '默认鲸鱼声',
      whaleHint: '合成的座头鲸长鸣，随插件提供，无需联网，也不占存储。',
      custom: '自定义音频',
      upload: '上传音频…',
      preview: '试听',
      remove: '移除自定义音频',
      notUploaded: '尚未上传',
      uploadHint: '支持 MP3、WAV、OGG、M4A 等浏览器可解码的音频，单个文件最大 10 MB、时长不超过 30 秒。文件只保存在本机浏览器，不会上传到服务器。',
      saved: '已保存，下次对话结束就会播放。',
      removed: '已移除自定义音频，改回默认鲸鱼声。',
      memoryOnly: '文件已生效，但无法写入浏览器存储，刷新后会丢失。',
      busy: '正在读取音频…',
      errorType: '这不是可识别的音频文件。',
      errorSize: '文件超过 10 MB，请换一个更小的文件。',
      errorDecode: '无法解码这个音频文件，请换成 MP3 或 WAV 再试。',
      blocked: '浏览器当前不允许播放声音，请点一下页面再试。',
      errorLong: '音频太长，请选择 30 秒以内的提示音。',
      errorRemove: '删除已保存的音频失败，刷新后它可能还会出现。',
      muted: '音量是 0，先把音量滑块调大再试听。',
      savedOff: '已保存。提示音现在处于关闭或静音状态，打开开关并把音量调大后才会播放。',
      loading: '正在读取…',
    }

    const enDict = {
      title: 'Sound settings',
      intro: 'Plays a sound whenever a conversation finishes — when DSH returns from running to idle.',
      enabled: 'Enable the sound',
      enabledHint: 'When off, no sound plays as a conversation finishes.',
      volume: 'Volume',
      volumeHint: 'Affects the completion sound only.',
      sound: 'Sound',
      whale: 'Default whale call',
      whaleHint: 'A synthesized humpback-like moan shipped with the plugin. No download, no storage.',
      custom: 'Your own audio',
      upload: 'Upload audio…',
      preview: 'Preview',
      remove: 'Remove custom audio',
      notUploaded: 'Nothing uploaded yet',
      uploadHint: 'MP3, WAV, OGG, M4A and anything else this browser can decode, up to 10 MB and 30 seconds each. The file stays in this browser and is never uploaded to a server.',
      saved: 'Saved — the next finished conversation will play it.',
      removed: 'Custom audio removed; the default whale call is back.',
      memoryOnly: 'The audio works now, but browser storage refused it, so it is lost on reload.',
      busy: 'Reading audio…',
      errorType: 'That file is not a recognizable audio file.',
      errorSize: 'The file is larger than 10 MB. Pick a smaller one.',
      errorDecode: 'This audio file could not be decoded. Try MP3 or WAV.',
      blocked: 'The browser is not allowing sound right now. Click the page once and try again.',
      errorLong: 'The audio is longer than 30 seconds. Pick a shorter sound.',
      errorRemove: 'Could not delete the stored audio; it may come back after a reload.',
      muted: 'The volume is 0 — raise the slider before previewing.',
      savedOff: 'Saved. The sound is off or muted right now — turn it on and raise the volume for it to play.',
      loading: 'Loading…',
    }

    /** Translate through the bound namespace; replaced by apply(). */
    let tr = (key) => key

    // ---------------------------------------------------------------------
    // Shared state
    // ---------------------------------------------------------------------

    const state = {
      enabled: true,
      volume: 0.6,
      /** 'whale' (default) or 'custom'. */
      source: 'whale',
      /** { name, type, size, savedAt, blob } once a custom file is loaded. */
      custom: null,
      /** Decoded AudioBuffer for the custom file. */
      customBuffer: null,
      ready: false,
    }

    const listeners = new Set()
    /** Unique per mounted page, so hint ids cannot collide. */
    let instanceSeq = 0

    function emit() {
      for (const listener of [...listeners]) {
        try { listener() } catch (error) { console.error('[whalesong] listener failed', error) }
      }
    }

    function clampVolume() {
      const value = Number(state.volume)
      if (!Number.isFinite(value)) return 0.6
      return Math.min(1, Math.max(0, value))
    }

    // ---------------------------------------------------------------------
    // Preferences and browser-local audio storage
    // ---------------------------------------------------------------------

    function readPrefs() {
      try {
        const raw = window.localStorage.getItem(PREFS_KEY)
        if (!raw) return
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed.enabled === 'boolean') state.enabled = parsed.enabled
        if (parsed && typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)) {
          state.volume = Math.min(1, Math.max(0, parsed.volume))
        }
        if (parsed && (parsed.source === 'custom' || parsed.source === 'whale')) state.source = parsed.source
      } catch (error) {
        console.error('[whalesong] could not read preferences', error)
      }
    }

    function writePrefs() {
      try {
        window.localStorage.setItem(PREFS_KEY, JSON.stringify({
          enabled: state.enabled,
          volume: state.volume,
          source: state.source,
        }))
      } catch (error) {
        console.error('[whalesong] could not save preferences', error)
      }
    }

    function openDb() {
      return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
          reject(new Error('IndexedDB is unavailable'))
          return
        }
        const request = indexedDB.open(DB_NAME, 1)
        request.onupgradeneeded = () => {
          const db = request.result
          if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE)
        }
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error || new Error('IndexedDB open failed'))
        request.onblocked = () => reject(new Error('IndexedDB open blocked'))
      })
    }

    function withStore(mode, run) {
      return openDb().then((db) => new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, mode)
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => { db.close(); reject(tx.error) }
        tx.onabort = () => { db.close(); reject(tx.error || new Error('IndexedDB transaction aborted')) }
        try {
          run(tx.objectStore(DB_STORE))
        } catch (error) {
          try { tx.abort() } catch { /* already settled */ }
          db.close()
          reject(error)
        }
      }))
    }

    function readRecord() {
      return openDb().then((db) => new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readonly')
        const request = tx.objectStore(DB_STORE).get(RECORD_KEY)
        request.onsuccess = () => resolve(request.result || null)
        request.onerror = () => reject(request.error)
        tx.oncomplete = () => db.close()
        tx.onerror = () => { db.close(); reject(tx.error) }
      }))
    }

    function writeRecord(record) { return withStore('readwrite', (store) => store.put(record, RECORD_KEY)) }
    function deleteRecord() { return withStore('readwrite', (store) => store.delete(RECORD_KEY)) }

    let initPromise = null
    /** Read stored preferences and the uploaded audio once per page. */
    function init() {
      if (initPromise) return initPromise
      initPromise = (async () => {
        readPrefs()
        try {
          const record = await readRecord()
          if (record && record.blob) {
            const buffer = await decodeBlob(record.blob)
            if (buffer.duration > MAX_SECONDS) {
              throw new Error(`stored custom audio is ${Math.round(buffer.duration)}s long, over the ${MAX_SECONDS}s limit`)
            }
            state.custom = {
              name: record.name || 'audio',
              type: record.type || '',
              size: record.size || 0,
              savedAt: record.savedAt || 0,
              blob: record.blob,
            }
            state.customBuffer = buffer
          }
        } catch (error) {
          console.error('[whalesong] could not load the custom audio', error)
        }
        if (state.source === 'custom' && !state.customBuffer) state.source = 'whale'
        state.ready = true
        emit()
      })()
      return initPromise
    }

    // ---------------------------------------------------------------------
    // Audio
    // ---------------------------------------------------------------------

    let audioCtx = null

    function ensureAudio() {
      try {
        if (audioCtx && audioCtx.state === 'closed') audioCtx = null
        if (!audioCtx) {
          const Ctor = window.AudioContext || window.webkitAudioContext
          if (!Ctor) return null
          audioCtx = new Ctor()
        }
        if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {})
        return audioCtx
      } catch (error) {
        console.error('[whalesong] could not open the audio context', error)
        return null
      }
    }

    let whaleWave = null
    let whaleWaveOwner = null

    /** One harmonic-rich periodic wave shared by every whale voice. */
    function whalePeriodicWave(ac) {
      if (whaleWave && whaleWaveOwner === ac) return whaleWave
      const harmonics = [0, 1, 0.62, 0.34, 0.2, 0.12, 0.07, 0.04]
      const imag = new Float32Array(harmonics.length)
      for (let i = 1; i < harmonics.length; i += 1) imag[i] = harmonics[i]
      whaleWave = ac.createPeriodicWave(new Float32Array(harmonics.length), imag)
      whaleWaveOwner = ac
      return whaleWave
    }

    /** Fundamental glide of the moan: [seconds from start, Hz]. */
    const WHALE_TRACK = [
      [0, 372],
      [0.45, 300],
      [1.05, 246],
      [1.6, 262],
      [2.2, 218],
      [2.9, 196],
    ]

    /** Schedule the synthesized humpback-like call; returns its stop handle. */
    function scheduleWhale(ac, out, start) {
      const finish = start + 3.05
      const master = ac.createGain()
      master.gain.setValueAtTime(0.0001, start)
      master.gain.exponentialRampToValueAtTime(0.5, start + 0.3)
      master.gain.linearRampToValueAtTime(0.4, start + 1.7)
      master.gain.exponentialRampToValueAtTime(0.0008, start + 2.95)
      master.connect(out)

      const filter = ac.createBiquadFilter()
      filter.type = 'lowpass'
      filter.Q.value = 6
      filter.frequency.setValueAtTime(1680, start)
      filter.frequency.exponentialRampToValueAtTime(760, start + 2.9)
      filter.connect(master)

      // Slow vibrato, a shared depth node feeding every voice.
      const lfo = ac.createOscillator()
      lfo.frequency.value = 5.2
      const lfoDepth = ac.createGain()
      lfoDepth.gain.value = 4.2
      lfo.connect(lfoDepth)
      lfo.start(start)
      lfo.stop(finish)

      const wave = whalePeriodicWave(ac)
      const voices = [
        { mul: 1, detune: 0, level: 0.55 },
        { mul: 2, detune: 7, level: 0.13 },
        { mul: 0.5, detune: -6, level: 0.2 },
      ]
      const oscillators = []
      for (const voice of voices) {
        const osc = ac.createOscillator()
        osc.setPeriodicWave(wave)
        osc.detune.value = voice.detune
        osc.frequency.setValueAtTime(WHALE_TRACK[0][1] * voice.mul, start)
        for (let i = 1; i < WHALE_TRACK.length; i += 1) {
          osc.frequency.exponentialRampToValueAtTime(WHALE_TRACK[i][1] * voice.mul, start + WHALE_TRACK[i][0])
        }
        const gain = ac.createGain()
        gain.gain.value = voice.level
        osc.connect(gain)
        gain.connect(filter)
        lfoDepth.connect(osc.frequency)
        osc.start(start)
        osc.stop(finish)
        oscillators.push(osc)
      }

      // A short feedback delay stands in for the space around the call.
      const delay = ac.createDelay(0.6)
      delay.delayTime.value = 0.19
      const feedback = ac.createGain()
      feedback.gain.value = 0.26
      const wet = ac.createGain()
      wet.gain.value = 0.24
      filter.connect(delay)
      delay.connect(feedback)
      feedback.connect(delay)
      delay.connect(wet)
      wet.connect(master)

      const release = () => {
        for (const node of [master, filter, delay, feedback, wet]) {
          try { node.disconnect() } catch { /* already gone */ }
        }
      }
      oscillators[0].onended = release

      return {
        stop() {
          for (const osc of oscillators) {
            try { osc.stop() } catch { /* already stopped */ }
          }
          try { lfo.stop() } catch { /* already stopped */ }
          release()
        },
      }
    }

    /** Playback currently sounding; a new sound replaces it instead of stacking. */
    let activePlayback = null
    /** Every new playback invalidates a pending resume from an earlier one. */
    let playRequest = 0

    function stopActive() {
      const current = activePlayback
      activePlayback = null
      if (current == null) return
      try { current.stop() } catch (error) { console.error('[whalesong] could not stop playback', error) }
    }

    /** Ramp a gain to silence before tearing its nodes down, so cuts do not click. */
    function fadeOut(ac, gain, tearDown) {
      try {
        const now = ac.currentTime
        gain.gain.cancelScheduledValues(now)
        gain.gain.setValueAtTime(gain.gain.value, now)
        gain.gain.linearRampToValueAtTime(0, now + 0.03)
      } catch (error) {
        console.error('[whalesong] could not fade out', error)
      }
      window.setTimeout(tearDown, 40)
    }

    function startWhale(ac) {
      const out = ac.createGain()
      out.gain.value = clampVolume()
      out.connect(ac.destination)
      const scheduled = scheduleWhale(ac, out, ac.currentTime + 0.04)
      let timer = 0
      const handle = {
        stop() {
          window.clearTimeout(timer)
          fadeOut(ac, out, () => {
            scheduled.stop()
            try { out.disconnect() } catch { /* already gone */ }
          })
        },
      }
      timer = window.setTimeout(() => {
        if (activePlayback === handle) activePlayback = null
        try { out.disconnect() } catch { /* already gone */ }
      }, 3800)
      activePlayback = handle
    }

    function startBuffer(ac, buffer) {
      const source = ac.createBufferSource()
      source.buffer = buffer
      const gain = ac.createGain()
      gain.gain.value = clampVolume()
      source.connect(gain)
      gain.connect(ac.destination)
      source.start()
      const handle = {
        stop() {
          fadeOut(ac, gain, () => {
            try { source.stop() } catch { /* already stopped */ }
            try { gain.disconnect() } catch { /* already gone */ }
          })
        },
      }
      source.onended = () => {
        if (activePlayback === handle) activePlayback = null
        try { gain.disconnect() } catch { /* already gone */ }
      }
      activePlayback = handle
    }

    /**
     * Schedule one sound only while the context runs. A suspended context has a
     * frozen clock, so scheduling into it would queue every blocked completion
     * and play them together on the next resume.
     */
    function playNow() {
      if (clampVolume() <= 0) return false
      const ac = ensureAudio()
      if (!ac) return false
      const request = ++playRequest
      const requestedAt = Date.now()
      const run = () => {
        stopActive()
        if (state.source === 'custom' && state.customBuffer != null) startBuffer(ac, state.customBuffer)
        else startWhale(ac)
      }
      if (ac.state === 'running') {
        run()
        return true
      }
      ac.resume().then(() => {
        // A deferred start may only play for the request that asked for it, soon after.
        if (request !== playRequest) return
        if (Date.now() - requestedAt > 1500) return
        if (!state.enabled) return
        if (ac.state === 'running') run()
      }).catch((error) => {
        console.error('[whalesong] the browser refused to resume audio', error)
      })
      return false
    }

    /** Playback used when a conversation finishes. */
    let lastCompletionAt = 0
    function playTurnSound() {
      if (!state.enabled) return
      const now = Date.now()
      if (now - lastCompletionAt < 1200) return
      lastCompletionAt = now
      try { playNow() } catch (error) { console.error('[whalesong] playback failed', error) }
    }

    /** Playback used by the settings page, ignoring the enabled switch. */
    async function previewSound() {
      if (clampVolume() <= 0) return 'muted'
      const ac = ensureAudio()
      if (!ac) return 'blocked'
      if (ac.state !== 'running') {
        try { await ac.resume() } catch { return 'blocked' }
      }
      if (ac.state !== 'running') return 'blocked'
      try {
        playRequest += 1
        stopActive()
        if (state.source === 'custom' && state.customBuffer != null) startBuffer(ac, state.customBuffer)
        else startWhale(ac)
        return 'ok'
      } catch (error) {
        console.error('[whalesong] preview failed', error)
        return 'blocked'
      }
    }

    let decodeCtx = null
    /** Decoding needs no output device, so an offline context keeps page load silent. */
    function decodeContext() {
      if (decodeCtx) return decodeCtx
      try {
        const Ctor = window.OfflineAudioContext || window.webkitOfflineAudioContext
        if (Ctor) {
          decodeCtx = new Ctor(2, 4410, 44100)
          return decodeCtx
        }
      } catch (error) {
        console.error('[whalesong] could not open a decode context', error)
      }
      return ensureAudio()
    }

    function decodeBlob(blob) {
      const ac = decodeContext()
      if (!ac) return Promise.reject(new Error('audio unavailable'))
      return blob.arrayBuffer().then((bytes) => new Promise((resolve, reject) => {
        let settled = false
        const ok = (value) => { if (!settled) { settled = true; resolve(value) } }
        const fail = (error) => { if (!settled) { settled = true; reject(error) } }
        try {
          const maybe = ac.decodeAudioData(bytes, ok, fail)
          if (maybe && typeof maybe.then === 'function') maybe.then(ok, fail)
        } catch (error) {
          fail(error)
        }
      }))
    }

    function formatSize(bytes) {
      if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
      if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
      return `${Math.max(1, Math.round(bytes / 1024))} KB`
    }

    function looksLikeAudio(file) {
      if (file.type && file.type.indexOf('audio/') === 0) return true
      return /\.(mp3|wav|ogg|oga|m4a|aac|flac|webm|opus)$/i.test(file.name || '')
    }

    /** Decode, validate, and store one uploaded file. */
    async function importFile(file) {
      if (!file || !looksLikeAudio(file)) return { ok: false, error: 'type' }
      if (file.size > MAX_BYTES) return { ok: false, error: 'size' }
      let buffer
      try {
        buffer = await decodeBlob(file)
      } catch (error) {
        console.error('[whalesong] could not decode the file', error)
        return { ok: false, error: 'decode' }
      }
      if (buffer.duration > MAX_SECONDS) return { ok: false, error: 'long' }
      const record = {
        name: file.name || 'audio',
        type: file.type || '',
        size: file.size,
        savedAt: Date.now(),
        blob: file,
      }
      try {
        await writeRecord(record)
        return { ok: true, record, buffer }
      } catch (error) {
        console.error('[whalesong] could not store the file', error)
        return { ok: true, record, buffer, warning: 'storage' }
      }
    }

    // ---------------------------------------------------------------------
    // Conversation-finish watcher
    // ---------------------------------------------------------------------

    /**
     * Global standard props carry `useSessionStatus`, a selector over every
     * Session's running state, and `useSessions`, the Session list that tells
     * the user's own conversations apart from subagent sessions. A running ->
     * idle transition on a user conversation means that conversation ended.
     */
    function StatusWatcher({ useSessionStatus, useSessions }) {
      if (typeof useSessionStatus !== 'function') return null
      if (typeof useSessions === 'function') return h(StatusWatcherWithList, { useSessionStatus, useSessions })
      return h(StatusWatcherWithoutList, { useSessionStatus })
    }

    /** Record this snapshot and report whether a user conversation just ended. */
    function detectFinished(previous, statuses, list) {
      const before = previous.current
      previous.current = statuses
      if (before == null || statuses == null) return false
      const ready = list != null && list.phase === 'ready'
      let finished = false
      statuses.forEach((status, sessionId) => {
        if (finished || status == null) return
        const old = before.get(sessionId)
        if (old == null || old.running !== true || status.running !== false) return
        // A subagent finishing is not the user's conversation ending.
        if (ready) {
          const summary = list.byId[sessionId]
          if (summary == null || summary.origin === 'subagent') return
        }
        // Idle while asking the user something is a question, not an ending.
        if (status.pendingInteraction != null) return
        finished = true
      })
      return finished
    }

    function StatusWatcherWithList({ useSessionStatus, useSessions }) {
      const statuses = useSessionStatus((value) => value)
      const list = useSessions((value) => value)
      const previous = React.useRef(null)
      React.useEffect(() => {
        if (detectFinished(previous, statuses, list)) playTurnSound()
      }, [statuses, list])
      return null
    }

    function StatusWatcherWithoutList({ useSessionStatus }) {
      const statuses = useSessionStatus((value) => value)
      const previous = React.useRef(null)
      React.useEffect(() => {
        if (detectFinished(previous, statuses, null)) playTurnSound()
      }, [statuses])
      return null
    }

    // ---------------------------------------------------------------------
    // Settings page
    // ---------------------------------------------------------------------

    const CSS = `
.dsh-ws-page { display: flex; flex-direction: column; font-size: 13px; color: var(--dsw-alias-label-primary); }
.dsh-ws-title { margin: 0; font-size: 16px; font-weight: 500; line-height: 22px; }
.dsh-ws-intro { margin: 4px 0 0; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-tertiary); }
.dsh-ws-rows { margin-top: 16px; }
.dsh-ws-row { display: flex; align-items: center; justify-content: space-between; gap: 24px; padding: 14px 0; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.dsh-ws-rowText { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dsh-ws-label { font-size: 13px; font-weight: 500; line-height: 20px; }
.dsh-ws-hint { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.dsh-ws-switch { position: relative; flex: none; box-sizing: border-box; width: 36px; height: 20px; padding: 0; border: 0; border-radius: 999px; background: var(--dsw-alias-border-l2); cursor: pointer; transition: background-color 120ms ease; }
.dsh-ws-switch.is-on { background: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
.dsh-ws-switch:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary))); outline-offset: 2px; }
.dsh-ws-knob { position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.28); transition: transform 120ms ease; }
.dsh-ws-switch.is-on .dsh-ws-knob { transform: translateX(16px); }
.dsh-ws-slider { display: flex; flex: none; align-items: center; gap: 10px; }
.dsh-ws-range { width: 160px; margin: 0; accent-color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
.dsh-ws-value { min-width: 34px; font-size: 12px; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-secondary); text-align: end; }
.dsh-ws-sound { display: flex; flex-direction: column; gap: 10px; padding: 14px 0 4px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.dsh-ws-choice { display: flex; flex-direction: column; gap: 10px; }
.dsh-ws-option { display: flex; flex-direction: column; gap: 2px; }
.dsh-ws-optionHead { display: flex; align-items: center; gap: 8px; font-size: 13px; line-height: 20px; cursor: pointer; }
.dsh-ws-option.is-disabled { color: var(--dsw-alias-label-secondary); }
.dsh-ws-option.is-disabled .dsh-ws-optionHead { cursor: default; }
.dsh-ws-optionHead input { margin: 0; accent-color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
.dsh-ws-optionHint { display: block; padding-left: 22px; }
.dsh-ws-radioText { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-ws-file { color: var(--dsw-alias-label-secondary); }
.dsh-ws-actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 2px 0; }
.dsh-ws-btn { box-sizing: border-box; height: 36px; padding: 0 14px; border-radius: var(--dsw-radius-md, 8px); border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 14px; line-height: 1; cursor: pointer; }
.dsh-ws-btn:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary))); outline-offset: 2px; }
.dsh-ws-btn:disabled { opacity: 0.55; cursor: default; }
@media (hover: hover) { .dsh-ws-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); } }
.dsh-ws-btn-primary { border-color: transparent; background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-base); }
@media (hover: hover) { .dsh-ws-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-label-primary); opacity: 0.86; } }
.dsh-ws-msg { margin: 6px 0 0; font-size: 12px; line-height: 18px; }
.dsh-ws-msg.is-ok, .dsh-ws-msg.is-warn { color: var(--dsw-alias-label-secondary); }
.dsh-ws-msg.is-error { color: var(--dsw-alias-state-error-primary); }
.dsh-ws-visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
`

    /** Config section on the bundle's page; `summary` is never asked for here. */
    function TurnWhaleConfigPage(props) {
      if (props == null || props.view === 'summary') return null
      return h(TurnWhaleSettings, null)
    }

    function TurnWhaleSettings() {
      const [, setRevision] = React.useState(0)
      const [message, setMessage] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const fileInput = React.useRef(null)

      React.useEffect(() => {
        const onChange = () => setRevision((value) => value + 1)
        listeners.add(onChange)
        // Stored preferences may have loaded before this page mounted: force one
        // read now, and let the pending init() emit when it settles.
        init()
        onChange()
        return () => { listeners.delete(onChange) }
      }, [])

      // Errors stay put; confirmations fade so the panel does not keep old news.
      React.useEffect(() => {
        if (message == null || message.kind === 'error') return undefined
        const timer = window.setTimeout(() => setMessage(null), 5000)
        return () => window.clearTimeout(timer)
      }, [message])

      const t = tr
      const ready = state.ready
      const hasCustom = ready && state.custom != null
      const volumePct = Math.round(clampVolume() * 100)
      const ids = React.useRef(null)
      if (ids.current == null) {
        instanceSeq += 1
        const suffix = instanceSeq
        ids.current = {
          enabled: `dsh-ws-enabled-hint-${suffix}`,
          volume: `dsh-ws-volume-hint-${suffix}`,
          whale: `dsh-ws-whale-hint-${suffix}`,
        }
      }

      const selectSource = (source) => {
        if (source === 'custom' && state.customBuffer == null) return
        state.source = source
        writePrefs()
        emit()
      }

      const openPicker = () => {
        if (fileInput.current) fileInput.current.click()
      }

      const onFile = async (event) => {
        const input = event.target
        const file = input.files && input.files[0]
        input.value = ''
        if (!file) return
        setMessage(null)
        setBusy(true)
        const result = await importFile(file)
        setBusy(false)
        if (!result.ok) {
          const key = result.error === 'type' ? 'errorType'
            : result.error === 'size' ? 'errorSize'
              : result.error === 'long' ? 'errorLong'
                : 'errorDecode'
          setMessage({ kind: 'error', text: tr(key) })
          return
        }
        state.custom = {
          name: result.record.name,
          type: result.record.type,
          size: result.record.size,
          savedAt: result.record.savedAt,
          blob: result.record.blob,
        }
        state.customBuffer = result.buffer
        state.source = 'custom'
        writePrefs()
        emit()
        if (result.warning === 'storage') setMessage({ kind: 'warn', text: tr('memoryOnly') })
        else if (!state.enabled || clampVolume() <= 0) setMessage({ kind: 'warn', text: tr('savedOff') })
        else setMessage({ kind: 'ok', text: tr('saved') })
      }

      const onRemove = async () => {
        setMessage(null)
        setBusy(true)
        try {
          await deleteRecord()
        } catch (error) {
          console.error('[whalesong] could not delete the stored file', error)
          setBusy(false)
          setMessage({ kind: 'error', text: tr('errorRemove') })
          return
        }
        setBusy(false)
        state.custom = null
        state.customBuffer = null
        if (state.source === 'custom') state.source = 'whale'
        writePrefs()
        emit()
        setMessage({ kind: 'ok', text: tr('removed') })
      }

      const onPreview = async () => {
        const result = await previewSound()
        if (result === 'muted') setMessage({ kind: 'warn', text: tr('muted') })
        else if (result === 'blocked') setMessage({ kind: 'error', text: tr('blocked') })
        else setMessage(null)
      }

      const customName = !ready ? t('loading') : hasCustom ? state.custom.name : t('notUploaded')
      const customMeta = hasCustom ? formatSize(state.custom.size) : null
      const source = ready ? state.source : 'whale'

      return h('div', { className: 'dsh-ws-page' },
        h('style', null, CSS),
        h('h2', { className: 'dsh-ws-title' }, t('title')),
        h('p', { className: 'dsh-ws-intro' }, t('intro')),
        h('div', { className: 'dsh-ws-rows' },
          h('div', { className: 'dsh-ws-row' },
            h('div', { className: 'dsh-ws-rowText' },
              h('div', { className: 'dsh-ws-label' }, t('enabled')),
              h('p', { className: 'dsh-ws-hint', id: ids.current.enabled }, t('enabledHint')),
            ),
            h('button', {
              type: 'button',
              role: 'switch',
              'aria-checked': state.enabled ? 'true' : 'false',
              'aria-label': t('enabled'),
              'aria-describedby': ids.current.enabled,
              className: state.enabled ? 'dsh-ws-switch is-on' : 'dsh-ws-switch',
              onClick: () => {
                state.enabled = !state.enabled
                writePrefs()
                emit()
              },
            }, h('span', { className: 'dsh-ws-knob' })),
          ),
          h('div', { className: 'dsh-ws-row' },
            h('div', { className: 'dsh-ws-rowText' },
              h('div', { className: 'dsh-ws-label' }, t('volume')),
              h('p', { className: 'dsh-ws-hint', id: ids.current.volume }, t('volumeHint')),
            ),
            h('div', { className: 'dsh-ws-slider' },
              h('input', {
                type: 'range',
                min: 0,
                max: 100,
                step: 5,
                value: volumePct,
                className: 'dsh-ws-range',
                'aria-label': t('volume'),
                'aria-valuetext': `${volumePct}%`,
                'aria-describedby': ids.current.volume,
                onChange: (event) => {
                  state.volume = Math.min(1, Math.max(0, Number(event.target.value) / 100))
                  writePrefs()
                  emit()
                },
              }),
              h('span', { className: 'dsh-ws-value', 'aria-hidden': 'true' }, `${volumePct}%`),
            ),
          ),
          h('div', { className: 'dsh-ws-sound' },
            h('div', { className: 'dsh-ws-label' }, t('sound')),
            h('div', { className: 'dsh-ws-choice', role: 'radiogroup', 'aria-label': t('sound') },
              h('div', { className: 'dsh-ws-option' },
                h('label', { className: 'dsh-ws-optionHead' },
                  h('input', {
                    type: 'radio',
                    name: 'dsh-ws-source',
                    checked: source === 'whale',
                    'aria-describedby': ids.current.whale,
                    onChange: () => selectSource('whale'),
                  }),
                  h('span', { className: 'dsh-ws-radioText' }, t('whale')),
                ),
                h('span', { className: 'dsh-ws-hint dsh-ws-optionHint', id: ids.current.whale }, t('whaleHint')),
              ),
              h('div', { className: hasCustom ? 'dsh-ws-option' : 'dsh-ws-option is-disabled' },
                h('label', { className: 'dsh-ws-optionHead' },
                  h('input', {
                    type: 'radio',
                    name: 'dsh-ws-source',
                    checked: source === 'custom',
                    disabled: !hasCustom,
                    onChange: () => selectSource('custom'),
                  }),
                  h('span', { className: 'dsh-ws-radioText' },
                    t('custom'),
                    h('span', { className: 'dsh-ws-file' },
                      ' · ',
                      customName,
                      customMeta == null ? '' : ` (${customMeta})`,
                    ),
                  ),
                ),
              ),
            ),
            h('div', { className: 'dsh-ws-actions' },
              h('button', {
                type: 'button',
                className: 'dsh-ws-btn dsh-ws-btn-primary',
                disabled: busy,
                onClick: openPicker,
              }, busy ? t('busy') : t('upload')),
              h('button', {
                type: 'button',
                className: 'dsh-ws-btn',
                disabled: busy,
                onClick: onPreview,
              }, t('preview')),
              h('button', {
                type: 'button',
                className: 'dsh-ws-btn',
                disabled: busy || !hasCustom,
                onClick: onRemove,
              }, t('remove')),
            ),
            h('input', {
              ref: fileInput,
              type: 'file',
              accept: 'audio/*,.mp3,.wav,.ogg,.oga,.m4a,.aac,.flac,.opus,.webm',
              className: 'dsh-ws-visually-hidden',
              tabIndex: -1,
              'aria-hidden': 'true',
              onChange: onFile,
            }),
            h('p', { className: 'dsh-ws-hint' }, t('uploadHint')),
            message == null ? null : h('p', {
              className: message.kind === 'error' ? 'dsh-ws-msg is-error'
                : message.kind === 'warn' ? 'dsh-ws-msg is-warn' : 'dsh-ws-msg is-ok',
              role: message.kind === 'error' ? 'alert' : 'status',
            }, message.text),
          ),
        ),
      )
    }

    // ---------------------------------------------------------------------
    // Plugin
    // ---------------------------------------------------------------------

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        tr = ctx.locale.bind(NS)

        ctx.effect(() => {
          const zh = ctx.locale.register(NS, 'zh', zhDict)
          const en = ctx.locale.register(NS, 'en', enDict)
          return () => { zh(); en() }
        }, 'whalesong: dictionaries')

        ctx.effect(() => ctx.on('locale/change', () => { emit() }), 'whalesong: locale repaint')

        // Disabling or reloading the bundle must stop whatever is sounding.
        ctx.effect(() => () => {
          playRequest += 1
          stopActive()
          if (audioCtx != null) {
            try { audioCtx.close() } catch (error) { console.error('[whalesong] could not close the audio context', error) }
            audioCtx = null
          }
        }, 'whalesong: audio teardown')

        void init()

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'whalesong-watcher',
          order: 0,
        }, StatusWatcher))

        // The key is the bundle's package name, so this page appears on our own
        // bundle page in the Plugins panel. Keep it equal to package.json "name".
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: 'dsh-whalesong',
        }, TurnWhaleConfigPage))
      },
    }
  },
})
