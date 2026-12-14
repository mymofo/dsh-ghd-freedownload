/**
 * dsh-ghd-freedownload — client half.
 *
 * 紧凑药丸式下载进度条（conversation.input.dock）：
 *  - 默认只占一行：环形进度 + 最多 3 个任务段 + 溢出计数「+N」 + 速度/剩余
 *  - 点击展开，列出全部任务（超过 4 个时在卡片内部滚动，行底色填充表示进度）
 *  - 每个任务是「取消」按钮：点一下变「确认删除 / 算了」，确认后停止任务并删除文件
 *  - 背景取系统 Canvas 色，随明暗主题自适应，不会透出下层对话文字
 * 数据来自 host 半的 /ghd-freedownload/tasks，每 1.5 秒拉一次；页面隐藏时停轮询。
 */
window.__ModuleLoader__.load({
  id: 'dsh-ghd-freedownload',
  factory: function (require) {
    'use strict'

    var React = require('react')
    var h = React.createElement
    var POLL_MS = 1500
    var IDLE_POLL_MS = 5000
    var FAIL_POLL_MS = 8000
    var MAX_SEGS = 3
    var RECENT_MS = 120000
    var LS_KEY = 'dsh-ghd-freedownload.expanded'
    // 低于这个速度就认为「这个源太慢」，在行内直接给出「换源」按钮
    var SLOW_BPS = 200 * 1024

    function formatBytes(n) {
      if (!n || n <= 0) return '0 B'
      var units = ['B', 'KB', 'MB', 'GB', 'TB']
      var i = 0
      var v = n
      while (v >= 1024 && i < units.length - 1) {
        v = v / 1024
        i = i + 1
      }
      return (i === 0 || v >= 100 ? Math.round(v) : v.toFixed(1)) + ' ' + units[i]
    }

    function formatEta(seconds) {
      if (!isFinite(seconds) || seconds <= 0) return ''
      var s = Math.round(seconds)
      if (s < 60) return s + 's'
      var m = Math.floor(s / 60)
      var r = s % 60
      var rr = r < 10 ? '0' + r : String(r)
      if (m < 60) return m + ':' + rr
      var hh = Math.floor(m / 60)
      var mm = m % 60
      return hh + ':' + (mm < 10 ? '0' + mm : String(mm)) + ':' + rr
    }

    var STATUS_LABEL = { running: '下载中', paused: '已暂停', waiting: '排队中', failed: '失败' }
    var ACTIVE = { running: true, paused: true, waiting: true, failed: true }

    function useGhdTasks() {
      var pair = React.useState({ tasks: [], error: null, loaded: false })
      var value = pair[0]
      var setValue = pair[1]
      var samples = React.useRef({})
      var finished = React.useRef({})
      var seenActive = React.useRef({})
      // GD 会自己把已完成任务从列表里清掉；这里留一份快照，让「已完成」一直显示到用户点垃圾桶清除为止。
      var retained = React.useRef({})

      React.useEffect(function () {
        var alive = true
        var timer = null
        var busy = false
        var fails = 0

        function schedule(ms) {
          if (!alive) return
          if (timer) window.clearTimeout(timer)
          timer = window.setTimeout(tick, ms)
        }

        function tick() {
          if (!alive) return
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
            schedule(4000)
            return
          }
          if (busy) return
          busy = true
          var controller = typeof AbortController === 'function' ? new AbortController() : null
          var guard = window.setTimeout(function () {
            busy = false
            if (controller) {
              try { controller.abort() } catch (error) { /* 忽略 */ }
            }
            schedule(FAIL_POLL_MS)
          }, 12000)
          fetch('/ghd-freedownload/tasks', controller ? { cache: 'no-store', signal: controller.signal } : { cache: 'no-store' })
            .then(function (response) { return response.json() })
            .then(function (data) {
              window.clearTimeout(guard)
              busy = false
              fails = 0
              if (!alive) return
              var now = Date.now()
              var previous = samples.current
              var next = {}
              var finishedAt = finished.current
              var seen = seenActive.current
              var rows = (data.tasks || []).map(function (task) {
                var active = ACTIVE[task.status] === true && task.status !== 'failed'
                var bytes = (task.progress || 0) / 100 * (task.fileSize || 0)
                var last = previous[task.taskId]
                var speed = 0
                if (active && last && now > last.at) {
                  if (bytes > last.bytes) {
                    speed = (bytes - last.bytes) / ((now - last.at) / 1000)
                    if (!(speed > 0)) speed = 0
                    else if (last.speed) speed = last.speed * 0.4 + speed * 0.6
                  } else if (now - last.at > 3000) {
                    speed = 0
                  } else if (last.speed) {
                    speed = last.speed
                  }
                }
                next[task.taskId] = { at: now, bytes: bytes, speed: speed }
                var left = active && speed > 0 ? Math.max(0, (task.fileSize || 0) - bytes) / speed : 0
                var wasActive = seen[task.taskId] === true
                if (active) {
                  seen[task.taskId] = true
                  delete finishedAt[task.taskId]
                } else if (task.status === 'completed' || task.status === 'failed') {
                  if (!finishedAt[task.taskId]) finishedAt[task.taskId] = wasActive ? now : now - RECENT_MS - 1
                  delete seen[task.taskId]
                }
                return {
                  task: task,
                  bytes: bytes,
                  speed: speed,
                  remaining: left,
                  active: active,
                  doneAt: finishedAt[task.taskId] || 0,
                }
              })
              var present = {}
              rows.forEach(function (row) {
                present[row.task.taskId] = true
                if (row.active === true) {
                  delete retained.current[row.task.taskId]
                  return
                }
                if (row.task.status === 'completed' || row.task.status === 'failed') {
                  retained.current[row.task.taskId] = row
                }
              })
              Object.keys(retained.current).forEach(function (id) {
                if (present[id] === true) return
                var snapshot = retained.current[id]
                if (snapshot && snapshot.task) rows.push(snapshot)
              })
              var retainedKeys = Object.keys(retained.current)
              while (retainedKeys.length > 60) {
                delete retained.current[retainedKeys.shift()]
              }
              var live = rows.filter(function (row) { return row.active === true })
              samples.current = next
              setValue({ tasks: rows, error: data.ok === true ? null : data.error, loaded: true })
              schedule(live.length > 0 ? POLL_MS : IDLE_POLL_MS)
            })
            .catch(function (error) {
              window.clearTimeout(guard)
              busy = false
              if (!alive) return
              fails = fails + 1
              // 刚重启 / 刷新时 host 半可能还没挂上路由，前两次失败先当作「还在连」，8 秒后再说
              if (fails >= 3) {
                setValue(function (previous) {
                  return {
                    tasks: previous.tasks || [],
                    error: String(error && error.message ? error.message : error),
                    loaded: true,
                  }
                })
                schedule(FAIL_POLL_MS)
              } else {
                schedule(POLL_MS)
              }
            })
        }

        function onVisible() {
          if (!alive) return
          if (typeof document === 'undefined' || document.visibilityState === 'visible') {
            busy = false
            schedule(0)
          }
        }

        tick()
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
        return function () {
          alive = false
          if (timer) window.clearTimeout(timer)
          if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
        }
      }, [])

      return value
    }

    function sendAction(op, taskId, onFail, deleteFiles) {
      function fail(message) {
        if (typeof onFail === 'function') onFail(message)
      }
      var endpoint = '/ghd-freedownload/action?op=' + op + '&taskId=' + encodeURIComponent(taskId)
      if (deleteFiles === true) endpoint = endpoint + '&deleteFiles=1'
      try {
        fetch(endpoint, { method: 'POST' })
          .then(function (response) { return response.json() })
          .then(function (data) {
            if (data && data.ok === false) fail(data.error || '操作失败')
          })
          .catch(function (error) { fail(String(error)) })
      } catch (error) {
        fail(String(error))
      }
    }

    function summarize(items) {
      if (items.length === 1) {
        var one = items[0]
        return {
          pct: Math.max(0, Math.min(100, one.task.progress || 0)),
          speed: one.speed,
          remaining: one.remaining,
          doneBytes: one.bytes || 0,
          totalBytes: one.task.fileSize || 0,
          label: one.task.name || one.task.taskId,
          failed: one.task.status === 'failed',
          paused: one.task.status === 'paused',
        }
      }
      var totalSize = 0
      var done = 0
      var speed = 0
      var failed = 0
      var paused = 0
      items.forEach(function (it) {
        totalSize += it.task.fileSize || 0
        done += it.bytes || 0
        speed += it.speed || 0
        if (it.task.status === 'failed') failed = failed + 1
        if (it.task.status === 'paused') paused = paused + 1
      })
      return {
        pct: totalSize > 0 ? done / totalSize * 100 : 0,
        speed: speed,
        remaining: speed > 0 ? Math.max(0, totalSize - done) / speed : 0,
        doneBytes: done,
        totalBytes: totalSize,
        label: items.length + ' 个下载',
        failed: failed > 0,
        paused: paused === items.length,
      }
    }

    function Ring(props) {
      var pct = Math.max(0, Math.min(100, props.pct || 0))
      var r = 5.4
      var c = 2 * Math.PI * r
      var on = c * pct / 100
      return h(
        'svg',
        { width: 14, height: 14, viewBox: '0 0 14 14', 'aria-hidden': 'true', style: { flex: '0 0 auto', marginRight: 1 } },
        h('circle', { cx: 7, cy: 7, r: r, fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, opacity: 0.22 }),
        h('circle', {
          cx: 7,
          cy: 7,
          r: r,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeDasharray: on + ' ' + c,
          transform: 'rotate(-90 7 7)',
          style: { transition: 'stroke-dasharray 400ms linear' },
        })
      )
    }

    var basePill = {
      display: 'flex',
      flexDirection: 'column',
      alignSelf: 'center',
      // 占满对话框宽度，窗口变窄时跟着自适应收窄：少换行、少一层高度
      width: '100%',
      maxWidth: '100%',
      minWidth: 0,
      margin: '1px auto',
      background: 'Canvas',
      color: 'CanvasText',
      border: '1px solid rgba(128,128,128,0.32)',
      boxShadow: '0 2px 10px rgba(0,0,0,0.10)',
      font: '12px/1.2 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
      overflow: 'hidden',
      pointerEvents: 'auto',
    }

    var headStyle = {
      display: 'flex',
      alignItems: 'center',
      flexWrap: 'nowrap',
      gap: 7,
      padding: '4px 10px 4px 9px',
      cursor: 'pointer',
      userSelect: 'none',
      minWidth: 0,
      overflow: 'hidden',
      whiteSpace: 'nowrap',
    }

    var segsStyle = {
      display: 'flex',
      alignItems: 'center',
      gap: 0,
      flex: '1 1 auto',
      minWidth: 0,
      overflow: 'hidden',
    }

    var segStyle = {
      position: 'relative',
      display: 'flex',
      alignItems: 'baseline',
      gap: 4,
      flex: '0 1 auto',
      minWidth: 0,
      padding: '1px 7px',
      overflow: 'hidden',
    }

    var segDividerStyle = { borderLeft: '1px solid rgba(128,128,128,0.24)' }

    var segFillStyle = {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      background: 'rgba(128,128,128,0.24)',
      boxShadow: 'inset -1px 0 0 rgba(128,128,128,0.50)',
      transition: 'width 450ms linear',
      pointerEvents: 'none',
    }

    var segNameStyle = {
      maxWidth: 146,
      minWidth: 0,
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
      opacity: 0.86,
    }

    var segPctStyle = {
      flex: '0 0 auto',
      opacity: 0.5,
      fontSize: 11.5,
      fontVariantNumeric: 'tabular-nums',
    }

    var metaStyle = {
      flex: '0 0 auto',
      minWidth: 0,
      maxWidth: 300,
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      opacity: 0.5,
      fontSize: 11.5,
      fontVariantNumeric: 'tabular-nums',
      whiteSpace: 'nowrap',
    }

    var chevStyle = {
      flex: '0 0 auto',
      opacity: 0.42,
      display: 'flex',
      transition: 'transform 200ms ease',
    }

    function Chevron() {
      return h(
        'svg',
        { width: 10, height: 10, viewBox: '0 0 10 10', 'aria-hidden': 'true', style: { display: 'block' } },
        h('path', {
          d: 'M2 6.2 L5 3.2 L8 6.2',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        })
      )
    }

    var warnStyle = {
      flex: '0 0 auto',
      width: 13,
      height: 13,
      borderRadius: 7,
      border: '1px solid rgba(210,90,80,0.85)',
      fontSize: 9,
      lineHeight: '11px',
      textAlign: 'center',
      opacity: 0.9,
    }

    function noFocus(event) {
      if (event && event.preventDefault) event.preventDefault()
    }

    var hintStyle = {
      flex: '0 0 auto',
      padding: '4px 10px 6px',
      fontSize: 11,
      lineHeight: '15px',
      opacity: 0.6,
      whiteSpace: 'normal',
      borderTop: '1px solid rgba(128,128,128,0.14)',
    }

    var bodyStyle = {
      display: 'flex',
      flexDirection: 'column',
      borderTop: '1px solid rgba(128,128,128,0.20)',
      alignSelf: 'stretch',
      // 不能钉死 360：窄窗口下药丸只有 ~359px，固定最小宽会让整行和按钮被裁掉。
      minWidth: 0,
      boxSizing: 'border-box',
    }

    var rowStyle = {
      position: 'relative',
      display: 'flex',
      flexDirection: 'column',
      gap: 0,
      flex: '0 0 auto',
      minHeight: 22,
      padding: '2px 10px 3px',
      overflow: 'visible',
    }

    var rowDividerStyle = { borderTop: '1px solid rgba(128,128,128,0.18)' }

    var rowFillStyle = {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      background: 'rgba(128,128,128,0.24)',
      boxShadow: 'inset -2px 0 0 rgba(128,128,128,0.55)',
      transition: 'width 450ms linear',
      pointerEvents: 'none',
    }

    var rowHeadStyle = { position: 'relative', display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: '0 0 auto', minHeight: 18, lineHeight: '16px', overflow: 'hidden' }

    var confirmStyle = { display: 'flex', alignItems: 'center', gap: 4, flex: '0 0 auto' }

    var rowNameStyle = {
      flex: '1 1 auto',
      minWidth: 0,
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
      opacity: 0.84,
    }

    // 行内的进度摘要必须可收缩：flex '0 0 auto' 会把它和按钮一起顶出行外，窄窗口下按钮被裁掉。
    var rowMetaStyle = Object.assign({}, metaStyle, { flex: '0 1 auto', maxWidth: 250 })

    var btnStyle = {
      flex: '0 0 auto',
      border: '1px solid rgba(128,128,128,0.35)',
      borderRadius: 6,
      background: 'transparent',
      color: 'inherit',
      opacity: 0.62,
      cursor: 'pointer',
      font: 'inherit',
      fontSize: 11,
      lineHeight: '16px',
      padding: '0 6px',
    }

    var rowPanelStyle = {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 4,
      margin: '2px 0 1px',
      paddingTop: 3,
      borderTop: '1px dashed rgba(128,128,128,0.28)',
    }

    var panelBtnStyle = Object.assign({}, btnStyle, { opacity: 0.9, padding: '1px 8px' })

    var panelMutedStyle = Object.assign({}, panelBtnStyle, { opacity: 0.32, cursor: 'default' })

    var panelDangerStyle = Object.assign({}, panelBtnStyle, {
      opacity: 0.95,
      color: 'rgba(200,70,60,0.95)',
      borderColor: 'rgba(200,70,60,0.55)',
    })

    // 「换源」：提醒 AI 这条链接太慢，让 AI 去找替代链接（点一次就发，不做二次确认）
    var panelSlowStyle = Object.assign({}, panelBtnStyle, {
      fontWeight: 600,
      borderColor: 'rgba(226,150,42,0.7)',
    })

    var btnSlowStyle = Object.assign({}, {
      flex: '0 0 auto',
      border: '1px solid rgba(128,128,128,0.35)',
      borderRadius: 6,
      background: 'transparent',
      color: 'inherit',
      opacity: 0.62,
      cursor: 'pointer',
      font: 'inherit',
    }, {
      opacity: 0.95,
      fontWeight: 600,
      padding: '1px 6px',
      borderColor: 'rgba(226,150,42,0.75)',
    })

    function TaskRow(props) {
      var item = props.item
      var task = item.task
      var pair = React.useState(false)
      var confirming = pair[0]
      var setConfirming = pair[1]

      var armPair = React.useState(false)
      var armed = armPair[0]
      var setArmed = armPair[1]

      React.useEffect(function () {
        if (props.menuOpen !== true) {
          setArmed(false)
          setConfirming(false)
        }
      }, [props.menuOpen])
      var failed = task.status === 'failed'
      var isDone = item.active !== true
      var active = item.active === true
      var isSlow = active && item.speed > 0 && item.speed < SLOW_BPS
      var completed = isDone && task.status === 'completed'
      var pct = failed ? Math.max(0, Math.min(100, task.progress || 0)) : (isDone ? 100 : Math.max(0, Math.min(100, task.progress || 0)))
      var meta = [pct.toFixed(1) + '%']
      // 已下载 / 总大小：数字形式，例如「1.3 GB / 3.1 GB」
      if (task.fileSize > 0) meta.push(formatBytes(item.bytes) + ' / ' + formatBytes(task.fileSize))
      if (failed) {
        meta.push('失败')
      } else if (isDone) {
        meta.push('已完成')
      } else {
        if (item.speed > 0) meta.push(formatBytes(item.speed) + '/s')
        if (item.remaining > 0) meta.push('剩 ' + formatEta(item.remaining))
        if (task.status !== 'running') meta.push(STATUS_LABEL[task.status] || task.status)
      }
      if (isSlow) meta.push('偏慢')
      function stop(event) {
        if (event && event.stopPropagation) event.stopPropagation()
      }
      var cancelNode = confirming
        ? h(
            'span',
            { style: confirmStyle },
            h(
              'button',
              {
                type: 'button',
                style: Object.assign({}, btnStyle, { opacity: 0.95, borderColor: 'rgba(210,90,80,0.85)' }),
                title: '停止这个任务并删除它已下载的文件',
                onClick: function (event) {
                  stop(event)
                  setConfirming(false)
                  if (typeof props.onRemove === 'function') props.onRemove(task.taskId)
                  sendAction('remove', task.taskId, function (message) {
                    if (typeof props.onRestore === 'function') props.onRestore(task.taskId)
                    if (typeof props.onFail === 'function') props.onFail(message)
                  }, true)
                },
              },
              '确认删除'
            ),
            h(
              'button',
              {
                type: 'button',
                style: btnStyle,
                title: '不动这个任务',
                onClick: function (event) {
                  stop(event)
                  setConfirming(false)
                },
              },
              '算了'
            )
          )
        : h(
            'button',
            {
              type: 'button',
              style: btnStyle,
              title: '停止下载并删除已下载的文件',
              onClick: function (event) {
                stop(event)
                setConfirming(true)
              },
            },
            '取消'
          )

      var moreNode = h(
        'button',
        {
          type: 'button',
          style: btnStyle,
          title: '更多：打开、复制链接、移除',
          'aria-label': '更多操作',
          onClick: function (event) {
            stop(event)
            if (typeof props.onMenu === 'function') props.onMenu(event, item)
          },
        },
        '···'
      )

      var openNode = completed
        ? h(
            'button',
            {
              type: 'button',
              style: btnStyle,
              title: '打开已下载的文件',
              onClick: function (event) {
                stop(event)
                if (typeof props.onOpen === 'function') props.onOpen(item, 'file')
              },
            },
            '打开'
          )
        : null

      // 行内「换源」常显：不用先展开、也不等它被判成慢；慢速时按钮高亮提醒
      var slowNode = h(
        'button',
        {
          type: 'button',
          style: isSlow ? btnSlowStyle : btnStyle,
          title: isSlow
            ? '这条链接偏慢？点一下让 AI 去找更快的替代链接'
            : '换一个更快的源：让 AI 去找替代链接并交给 Ghost Downloader',
          'aria-label': '提醒 AI 换源',
          onClick: function (event) {
            stop(event)
            if (typeof props.onAskAi === 'function') props.onAskAi(item)
          },
        },
        '换源'
      )
      var action = h(
        'span',
        { style: confirmStyle },
        completed ? openNode : slowNode,
        completed ? null : cancelNode,
        moreNode
      )

      var panelNode = null
      if (props.menuOpen === true) {
        var canOpenFile = completed && typeof task.name === 'string' && task.name !== ''
        var canOpenFolder = typeof task.outputFolder === 'string' && task.outputFolder !== ''
        var canCopyLink = typeof task.url === 'string' && task.url !== ''
        var canCopyName = typeof task.name === 'string' && task.name !== ''
        function panelClick(run, enabled) {
          return function (event) {
            stop(event)
            if (enabled === true) run()
          }
        }
        panelNode = h(
          'div',
          { style: rowPanelStyle },
          h(
            'button',
            {
              type: 'button',
              style: canOpenFile ? panelBtnStyle : panelMutedStyle,
              title: canOpenFile ? '打开已下载的文件' : (failed ? '这个任务失败了，文件不完整' : '文件还没下载完'),
              onClick: panelClick(function () {
                if (typeof props.onOpen === 'function') props.onOpen(item, 'file')
              }, canOpenFile),
            },
            '打开文件'
          ),
          h(
            'button',
            {
              type: 'button',
              style: canOpenFolder ? panelBtnStyle : panelMutedStyle,
              title: canOpenFolder ? '在资源管理器里定位这个任务' : '这个任务还没有输出目录',
              onClick: panelClick(function () {
                if (typeof props.onOpen === 'function') props.onOpen(item, isDone ? 'reveal' : 'folder')
              }, canOpenFolder),
            },
            isDone ? '打开所在文件夹' : '打开文件夹'
          ),
          h(
            'button',
            {
              type: 'button',
              style: canCopyLink ? panelBtnStyle : panelMutedStyle,
              title: canCopyLink ? '复制下载链接' : '没有记录到这个任务的链接',
              onClick: panelClick(function () {
                if (typeof props.onCopy === 'function') props.onCopy(task.url, '链接已复制')
              }, canCopyLink),
            },
            '复制链接'
          ),
          h(
            'button',
            {
              type: 'button',
              style: canCopyName ? panelBtnStyle : panelMutedStyle,
              title: '复制文件名',
              onClick: panelClick(function () {
                if (typeof props.onCopy === 'function') props.onCopy(task.name, '文件名已复制')
              }, canCopyName),
            },
            '复制文件名'
          ),
          h(
            'button',
            {
              type: 'button',
              style: active ? (isSlow ? panelSlowStyle : panelBtnStyle) : panelMutedStyle,
              title: active ? '这条链接太慢？点一下让 AI 去找更快的替代链接' : '只有正在下载的任务可以换源',
              'aria-label': '提醒 AI 换源',
              onClick: panelClick(function () {
                if (typeof props.onAskAi === 'function') props.onAskAi(item)
              }, active),
            },
            isSlow ? '太慢 · 换源' : '换源'
          ),
          h(
            'button',
            {
              type: 'button',
              style: armed ? panelDangerStyle : panelBtnStyle,
              title: isDone ? '从任务列表移除这条记录（不会删掉文件）' : '停止这个任务并删除它已下载的文件',
              onClick: function (event) {
                stop(event)
                if (!armed) {
                  setArmed(true)
                  return
                }
                setArmed(false)
                if (typeof props.onRemoveTask === 'function') props.onRemoveTask(task.taskId, !isDone)
              },
            },
            armed ? (isDone ? '再点一次移除' : '再点一次删除') : (isDone ? '从列表移除' : '取消下载')
          )
        )
      }

      return h(
        'div',
        {
          style: props.index > 0 ? Object.assign({}, rowStyle, rowDividerStyle) : rowStyle,
          onContextMenu: function (event) {
            if (event && event.preventDefault) event.preventDefault()
            stop(event)
            if (typeof props.onMenu === 'function') props.onMenu(event, item)
          },
        },
        h(
          'div',
          { style: rowHeadStyle },
          h('div', {
            style: failed
              ? Object.assign({}, rowFillStyle, { width: pct + '%', background: 'rgba(200,70,60,0.20)', boxShadow: 'inset -2px 0 0 rgba(200,70,60,0.55)' })
              : Object.assign({}, rowFillStyle, { width: pct + '%' }),
          }),
          h(
            'span',
            { style: isDone ? Object.assign({}, rowNameStyle, { opacity: 0.55 }) : rowNameStyle, title: task.outputFolder || task.name },
            task.name || task.taskId
          ),
          h('span', { style: rowMetaStyle }, meta.join(' · ')),
          action
        ),
        panelNode
      )
    }

    // 找到「下方聊天输入框」的外框，胶囊宽度/水平位置都跟着它走
    function findComposerBox() {
      if (typeof document === 'undefined') return null
      // DSH 输入区是 Lexical：卡片元素 [data-composer-card]（width:100%; max-width:var(--dsh-composer-card-max-width) 并居中），
      // 输入框本体是 [data-composer-input]。直接量这张卡片最准，不用再猜哪层祖先才是外框。
      var card = document.querySelector('[data-composer-card]')
      if (card && typeof card.getBoundingClientRect === 'function') {
        var cardRect = card.getBoundingClientRect()
        if (cardRect.width >= 240 && cardRect.height > 0) {
          return { w: Math.round(cardRect.width), cx: cardRect.left + cardRect.width / 2, left: cardRect.left, top: cardRect.top }
        }
      }
      var nodes = document.querySelectorAll('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"], textarea, [role="textbox"]')
      var best = null
      for (var i = 0; i < nodes.length; i += 1) {
        var node = nodes[i]
        if (!node || typeof node.getBoundingClientRect !== 'function') continue
        var inner = node.getBoundingClientRect()
        if (inner.width < 240 || inner.height <= 0) continue
        var area = inner.width * inner.height
        if (best === null || area > best.area) best = { node: node, inner: inner, area: area }
      }
      if (best === null) return null
      var innerBox = best.inner
      var shell = null
      var cur = best.node
      for (var k = 0; k < 8 && cur; k += 1) {
        var cs = window.getComputedStyle(cur)
        var w = cur.getBoundingClientRect().width
        var radius = parseFloat(cs.borderTopLeftRadius) || 0
        // 只认「和输入框本身差不多宽」的圆角外框：再往外一层的容器往往横跨整栏，宽度会大出好几千像素。
        // 取「最内层」的圆角外框（输入框自己的边框）。再往外一层就是横跨整栏的容器，宽度会大出很多。
        if (cs.display !== 'inline' && radius > 1 && w >= 240 && w <= innerBox.width + 160) { shell = cur; break }
        cur = cur.parentElement
      }
      var outer = (shell || best.node).getBoundingClientRect()
      if (!outer.width || outer.width < 240) outer = innerBox
      return { w: Math.round(outer.width), cx: outer.left + outer.width / 2, left: outer.left, top: outer.top }
    }

    function DownloadBar(props) {
      props = props || {}
      // 槽位会传 { t, sessionId, useInput, inputActions }（见 dsh-prompt-enhance 的 EnhanceButton）
      var inputActions = props.inputActions
      var draftReader = typeof props.useInput === 'function' ? props.useInput : null
      var currentDraft = draftReader === null ? '' : draftReader(function (state) { return state && typeof state.draft === 'string' ? state.draft : '' })
      var boxPair = React.useState(null)
      var box = boxPair[0]
      var setBox = boxPair[1]
      var rootRef = React.useRef(null)
      React.useEffect(function () {
        function measure() {
          var el = rootRef.current
          var target = findComposerBox()
          if (!el || !target) return
          var parent = el.parentElement
          if (!parent) return
          var pr = parent.getBoundingClientRect()
          if (!pr.width) return
          var dx = Math.round(target.cx - (pr.left + pr.width / 2))
          var off = Math.round(target.left - pr.left)
          var pw = Math.round(pr.width)
          // 兜住两种情况：卡片比槽位还宽、或卡片左边超出槽位（侧栏展开/缩放时）——都不许溢出。
          var w = Math.round(target.w)
          if (w > pw) w = pw
          if (off < 0) off = 0
          if (off + w > pw) off = Math.max(0, pw - w)
          setBox(function (prev) {
            if (prev && Math.abs(prev.w - w) < 1 && prev.dx === dx && prev.off === off && prev.pw === pw) return prev
            return { w: w, dx: dx, off: off, pw: pw }
          })
        }
        measure()
        var timer = window.setInterval(measure, 1200)
        window.addEventListener('resize', measure)
        var obs = null
        if (typeof ResizeObserver === 'function' && document.body) {
          obs = new ResizeObserver(measure)
          obs.observe(document.body)
        }
        return function () {
          window.clearInterval(timer)
          window.removeEventListener('resize', measure)
          if (obs) obs.disconnect()
        }
      }, [])
      var state = useGhdTasks()
      var pair = React.useState(function () {
        try {
          return window.localStorage.getItem(LS_KEY) === '1'
        } catch (error) {
          return false
        }
      })
      var expanded = pair[0]
      var setExpanded = pair[1]

      var hintPair = React.useState('')
      var hint = hintPair[0]
      var setHint = hintPair[1]

      var dropPair = React.useState({})
      var dropped = dropPair[0]
      var setDropped = dropPair[1]

      var menuPair = React.useState('')
      var menuId = menuPair[0]
      var setMenuId = menuPair[1]

      function forget(taskId) {
        setDropped(function (previous) {
          var next = Object.assign({}, previous)
          next[taskId] = true
          return next
        })
      }

      function recall(taskId) {
        setDropped(function (previous) {
          var next = Object.assign({}, previous)
          delete next[taskId]
          return next
        })
      }

      function removeTask(taskId, withFiles) {
        setMenuId('')
        forget(taskId)
        sendAction('remove', taskId, function (message) {
          recall(taskId)
          reportFailure(message)
        }, withFiles === true)
      }

      /** 一次性清掉列表里所有「已结束」记录（已完成 / 失败）：只移除任务记录，不动磁盘文件。 */
      function clearCompleted() {
        var ids = items
          .filter(function (item) {
            if (item.active === true) return false
            return item.task.status === 'completed' || item.task.status === 'failed'
          })
          .map(function (item) { return item.task.taskId })
        if (ids.length === 0) return
        setMenuId('')
        ids.forEach(function (id) {
          forget(id)
          sendAction('remove', id, function (message) {
            recall(id)
            reportFailure(message)
          }, false)
        })
        toast('已清除 ' + ids.length + ' 条已结束记录，文件已保留')
      }

      function toast(message) {
        setHint(String(message))
        window.setTimeout(function () { setHint('') }, 4000)
      }

      /**
       * 「换源」：把一条换源请求塞进当前会话的输入框并发出去，让 AI 去找替代链接。
       * 链接、文件名、进度、当前速度都带上，AI 不用再猜是哪条任务。
       */
      function askAiForSpeed(item) {
        var task = item && item.task ? item.task : null
        if (task === null) return
        var label = task.name || task.taskId
        var payload = {
          name: label,
          url: typeof task.url === 'string' ? task.url : '',
          pct: Math.max(0, Math.min(100, task.progress || 0)).toFixed(1) + '%',
          speed: item.speed > 0 ? formatBytes(item.speed) + '/s' : '未知',
        }
        var text = buildSlowRequest(payload)
        // 首选：输入框槽位直接给的 inputActions（官方写法，dsh-genui / dsh-prompt-enhance 同款）
        if (inputActions !== null && inputActions !== undefined && typeof inputActions.setDraft === 'function') {
          if (typeof inputActions.submit !== 'function') {
            reportFailure('这个版本的输入框不支持自动发送，请手动回车')
            return
          }
          var base = typeof currentDraft === 'string' ? currentDraft : ''
          var next = base.trim() === '' ? text : base.replace(/\s+$/, '') + '\n\n' + text
          try {
            inputActions.setDraft(next)
          } catch (error) {
            reportFailure('写入输入框失败：' + String((error && error.message) || error))
            return
          }
          var sent = null
          try {
            sent = inputActions.submit()
          } catch (error) {
            reportFailure('发送失败：' + String((error && error.message) || error))
            return
          }
          setMenuId('')
          Promise.resolve(sent).then(function (ok) {
            if (ok === false) reportFailure('AI 没收到消息（发送被拒绝），请再点一次')
            else toast('已提醒 AI：让它给「' + label + '」换个更快的链接')
          }).catch(function (error) {
            reportFailure('发送失败：' + String((error && error.message) || error))
          })
          return
        }
        // 兜底：走会话服务写草稿（inputActions 不可用时）
        if (typeof props.onAskAi !== 'function') {
          reportFailure('当前会话没有接入 AI 通道，无法提醒')
          return
        }
        var result = props.onAskAi(payload)
        if (result && result.ok === true) {
          setMenuId('')
          toast('已提醒 AI：让它给「' + label + '」换个更快的链接')
        } else {
          reportFailure('提醒失败：' + ((result && result.error) || '未知错误'))
        }
      }

      function openTarget(item, what) {
        var task = item && item.task ? item.task : null
        var taskId = task && typeof task.taskId === 'string' ? task.taskId : ''
        var folder = task && typeof task.outputFolder === 'string' ? task.outputFolder : ''
        var name = task && typeof task.name === 'string' ? task.name : ''
        if (taskId === '' && folder === '') {
          reportFailure('这条任务没有记录到目录，无法打开')
          return
        }
        var url = '/ghd-freedownload/open?what=' + encodeURIComponent(what) +
          '&taskId=' + encodeURIComponent(taskId) +
          '&folder=' + encodeURIComponent(folder) +
          '&name=' + encodeURIComponent(name)
        toast(what === 'file' ? '正在打开文件…' : '正在打开文件夹…')
        fetch(url, { method: 'POST' })
          .then(function (response) {
            return response.text().then(function (text) {
              var data = null
              try { data = JSON.parse(text) } catch (error) { data = null }
              if (data !== null && data.ok === true) {
                toast(what === 'file' ? '已打开文件' : '已打开文件夹')
                return
              }
              reportFailure(data && data.error ? data.error : ('打开失败（HTTP ' + response.status + '）'))
            })
          })
          .catch(function (error) {
            reportFailure('打开失败：' + String(error))
          })
      }

      function copyText(text, okMessage) {
        if (typeof text !== 'string' || text === '') return
        function done() { toast(okMessage) }
        function fallback() {
          try {
            var area = document.createElement('textarea')
            area.value = text
            area.style.position = 'fixed'
            area.style.left = '-9999px'
            area.style.opacity = '0'
            document.body.appendChild(area)
            area.select()
            var ok = document.execCommand('copy')
            document.body.removeChild(area)
            if (ok) done()
            else reportFailure('复制失败：浏览器拒绝了剪贴板写入')
          } catch (error) {
            reportFailure('复制失败：' + String(error))
          }
        }
        try {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(text).then(done).catch(fallback)
            return
          }
        } catch (error) {
          /* 走到 fallback */
        }
        fallback()
      }

      function openMenu(event, item) {
        if (!item) return
        if (event && event.preventDefault) event.preventDefault()
        if (event && event.stopPropagation) event.stopPropagation()
        var taskId = item && item.task ? item.task.taskId : ''
        if (taskId === '') return
        setMenuId(menuId === taskId ? '' : taskId)
      }

      function reportFailure(message) {
        var text = String(message === undefined || message === null ? '' : message)
        if (text.indexOf('cannot be paused') >= 0) {
          text = 'GD 拒绝暂停：这个任务正处在不可中断的步骤'
        } else if (text.indexOf('cannot be started') >= 0) {
          text = 'GD 拒绝继续：这个任务当前不能启动'
        } else if (text.indexOf('cannotRemove') >= 0 || text.indexOf('not found') >= 0) {
          text = 'GD 拒绝删除：任务可能已经结束或不存在'
        }
        setHint(text)
        window.setTimeout(function () { setHint('') }, 6000)
      }

      var items = state.tasks.filter(function (item) {
        if (dropped[item.task.taskId] === true) return false
        if (item.active === true) return true
        return item.task.status === 'completed' || item.task.status === 'failed'
      })
      // 进行中排最前、失败次之、已完成最后：折叠出的「+N」才会先收起旧记录，而不是把正在下载的藏起来。
      items = items.sort(function (a, b) {
        function rank(item) {
          if (item.active === true) return 0
          return item.task.status === 'failed' ? 1 : 2
        }
        var diff = rank(a) - rank(b)
        if (diff !== 0) return diff
        var da = a.doneAt || 0
        var db = b.doneAt || 0
        if (da !== db) return db - da
        return 0
      })

      if (items.length === 0) {
        if (state.loaded !== true || state.error === null || state.error === undefined) return null
        var reason = String(state.error)
        if (/ENOENT|ghd\.exe 不存在|spawn ghd/i.test(reason)) {
          reason = '没找到 Ghost Downloader（ghd.exe）：请先安装并启动 GD，或在环境变量 GHD_BIN 指定路径'
        }
        return h(
          'div',
          { style: Object.assign({}, basePill, { borderRadius: 999 }), title: reason },
          h(
            'div',
            { style: headStyle, onMouseDown: noFocus },
            h('span', { style: Object.assign({}, metaStyle, { opacity: 0.7 }) }, '下载进度不可用 · ' + reason)
          )
        )
      }
      // 窄窗口只放得下一两段：按视口宽度收缩段数，其余折进「+N」，避免名字被压成「u…」。
      // 药丸只占输入框宽度的 80%：按量到的实际宽度决定放几段，开着侧栏也不会算错。
      var maxSegs = MAX_SEGS
      var pillAvail = box && typeof box.w === 'number' ? Math.round(box.w * 0.8) : 0
      try {
        if (pillAvail <= 0) pillAvail = Math.round((window.innerWidth || 0) * 0.8)
        if (pillAvail > 0 && pillAvail < 430) maxSegs = 1
        else if (pillAvail > 0 && pillAvail < 640) maxSegs = 2
      } catch (error) {
        maxSegs = MAX_SEGS
      }
      var headItems = items.slice(0, maxSegs)
      var hiddenCount = items.length - headItems.length
      var hiddenSummary = hiddenCount > 0 ? summarize(items.slice(maxSegs)) : null
      var liveItems = items.filter(function (item) { return item.active === true })
      var liveCount = liveItems.length
      var doneCount = items.length - liveCount
      // 环形进度只看还在下载的：已结束记录会一直留着，混进去会让环永远停在接近 100%。
      var s = summarize(liveCount > 0 ? liveItems : items)
      var pct = liveCount > 0 ? s.pct : 100
      var finished = summarize(items)
      var total = []
      if (liveCount > 1) total.push(liveCount + ' 个下载')
      if (liveCount === 0 && !finished.failed) total.push('已完成')
      if (finished.totalBytes > 0) total.push(formatBytes(finished.doneBytes) + ' / ' + formatBytes(finished.totalBytes))
      if (s.speed > 0) total.push(formatBytes(s.speed) + '/s')
      if (s.remaining > 0 && liveCount > 0) total.push('剩 ' + formatEta(s.remaining))
      if (finished.failed) total.push('有失败')
      else if (liveCount > 0 && s.paused) total.push('已暂停')
      var totalLabel = total.join(' · ')

      var segNodes = []
      headItems.forEach(function (item, index) {
        var segDone = item.active !== true
        var one = segDone ? 100 : Math.max(0, Math.min(100, item.task.progress || 0))
        segNodes.push(
          h(
            'div',
            {
              key: item.task.taskId,
              style: index > 0 ? Object.assign({}, segStyle, segDividerStyle) : segStyle,
              title:
                (item.task.name || item.task.taskId) +
                ' · ' +
                (segDone ? '已完成' : Math.round(one) + '%') +
                (item.task.fileSize > 0 ? ' · ' + formatBytes(item.bytes) + ' / ' + formatBytes(item.task.fileSize) : ''),
            },
            h('div', { style: Object.assign({}, segFillStyle, { width: one + '%' }) }),
            h('span', { style: segNameStyle }, item.task.name || item.task.taskId),
            h('span', { style: segPctStyle }, segDone ? '✓' : Math.round(one) + '%')
          )
        )
      })

      if (hiddenSummary !== null) {
        segNodes.push(
          h(
            'span',
            {
              key: '__rest',
              style: Object.assign({}, segStyle, segDividerStyle, { opacity: 0.62 }),
              title: hiddenCount + ' 个任务已折叠，点击展开查看',
            },
            h('span', { style: segNameStyle }, '+' + hiddenCount),
            h('span', { style: segPctStyle }, Math.round(Math.max(0, Math.min(100, hiddenSummary.pct))) + '%')
          )
        )
      }

      function toggle() {
        setMenuId('')
        var next = !expanded
        setExpanded(next)
        try {
          window.localStorage.setItem(LS_KEY, next ? '1' : '0')
        } catch (error) {
          /* 忽略 */
        }
      }

      var clearBtnStyle = {
        flexShrink: 0,
        marginLeft: 2,
        padding: '2px 3px',
        border: 'none',
        borderRadius: 6,
        background: 'transparent',
        color: 'inherit',
        lineHeight: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        opacity: 0.6,
      }

      function TrashIcon() {
        return h(
          'svg',
          {
            width: 13,
            height: 13,
            viewBox: '0 0 14 14',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.3,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
            'aria-hidden': 'true',
          },
          h('path', { d: 'M2.6 4h8.8' }),
          h('path', { d: 'M5.6 4V2.9h2.8V4' }),
          h('path', { d: 'M3.8 4l.5 7.1h5.4L10.2 4' }),
          h('path', { d: 'M6 6.2v3' }),
          h('path', { d: 'M8 6.2v3' })
        )
      }

      // 直接在渲染时读一次输入卡片的真实宽度：不依赖 effect / state，卡片在页面里就一定能读到现在这一帧的值。
      var cardW = 0
      try {
        var cardEl = typeof document === 'undefined' ? null : document.querySelector('[data-composer-card]')
        if (cardEl) cardW = Math.round(cardEl.getBoundingClientRect().width) || 0
      } catch (cardErr) { cardW = 0 }

      return h(
        'div',
        {
          ref: rootRef,
          style: Object.assign({}, basePill, {
            borderRadius: expanded ? 12 : 999,
            position: 'relative',
          }, {
            alignSelf: 'center',
            width: cardW > 0 ? cardW : '100%',
            maxWidth: cardW > 0 ? cardW : 'var(--dsh-composer-card-max-width, 860px)',
            marginLeft: 'auto',
            marginRight: 'auto',
          }),
          onMouseDown: noFocus,
        },
        h(
          'div',
          { style: headStyle, onClick: toggle, onMouseDown: noFocus, 'aria-expanded': expanded ? 'true' : 'false', title: expanded ? '点击收起' : '点击展开全部任务' },
          h(Ring, { pct: pct }),
          h('span', { style: segsStyle, title: s.label }, segNodes),
          h('span', { style: Object.assign({}, metaStyle, { flex: '0 1 auto', minWidth: 0, marginLeft: 'auto', paddingLeft: 8, textAlign: 'right' }), title: totalLabel }, totalLabel),

          hint === '' ? null : h('span', { style: warnStyle, title: hint }, '!'),
          doneCount > 0
            ? h(
                'button',
                {
                  type: 'button',
                  style: clearBtnStyle,
                  title: '一次性清除全部已结束任务的记录（不删除文件）',
                  'aria-label': '清除已结束任务记录',
                  onClick: function (event) {
                    if (event && event.stopPropagation) event.stopPropagation()
                    if (event && event.preventDefault) event.preventDefault()
                    clearCompleted()
                  },
                },
                h(TrashIcon)
              )
            : null,
          h('span', { style: Object.assign({}, chevStyle, { transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)' }) }, h(Chevron))
        ),
        expanded
          ? h(
              'div',
              {
                style: items.length > 4
                  ? Object.assign({}, bodyStyle, { maxHeight: '34vh', overflowY: 'auto' })
                  : bodyStyle,
              },
              items.map(function (item, index) {
                return h(TaskRow, {
                  key: item.task.taskId,
                  item: item,
                  index: index,
                  onFail: reportFailure,
                  onRemove: forget,
                  onRestore: recall,
                  onMenu: openMenu,
                  onOpen: openTarget,
                  onCopy: copyText,
                  onAskAi: askAiForSpeed,
                  onRemoveTask: removeTask,
                  menuOpen: menuId === item.task.taskId,
                })
              }),
              hint === '' ? null : h('div', { style: hintStyle }, hint)
            )
          : null
      )
    }

    /** 换源请求的正文：任务信息写全，AI 拿到就能直接去找替代链接。 */
    function buildSlowRequest(payload) {
      var lines = []
      lines.push('【换源请求】下面这条下载太慢了，请帮我找一个更快的可用链接，并直接交给 Ghost Downloader 下载。')
      lines.push('')
      lines.push('- 文件名：' + (payload.name || '(未知)'))
      lines.push('- 当前链接：' + (payload.url || '(没有记录到链接)'))
      lines.push('- 当前进度：' + (payload.pct || '未知') + ' · 速度 ' + (payload.speed || '未知'))
      lines.push('')
      lines.push('换到能直连的替代链接后直接下载，并告诉我换成了哪一条；如果找不到可用的替代链接，也请明确告诉我「没找到」和原因，不要静默跳过。')
      return lines.join('\n')
    }

    /**
     * 把消息通过当前会话自己的输入框发给 AI：
     *  - conversation.input.for(actx) 拿输入框壳（dsh-client-ui-conversation 的公开面）
     *  - setDraft 写草稿（已有草稿时追加，不清掉用户正在写的内容）
     *  - submit('queue') 提交；会话正在跑时排到下一轮
     */
    /** 惰性取客户端服务：插件加载时不一定已就绪，点击时再拿更稳。 */
    function clientService(ctx, name) {
      try {
        if (typeof ctx.get === 'function') {
          var viaGet = ctx.get(name)
          if (viaGet !== undefined && viaGet !== null) return viaGet
        }
      } catch (error) {
        /* 继续走属性兜底 */
      }
      return ctx[name]
    }

    function notifyAi(ctx, sessionId, payload) {
      try {
        if (typeof sessionId !== 'string' || sessionId === '') return { ok: false, error: '拿不到当前会话' }
        var sessions = clientService(ctx, 'sessions')
        if (sessions === undefined || sessions === null || typeof sessions.scope !== 'function') {
          return { ok: false, error: '会话服务还没就绪，请稍后再点' }
        }
        var actx = sessions.scope(sessionId)
        if (actx === undefined || actx === null) return { ok: false, error: '会话作用域不可用' }
        var conversation = clientService(ctx, 'conversation')
        if (conversation === undefined || conversation === null || conversation.input === undefined) {
          return { ok: false, error: '会话服务不可用' }
        }
        var input = conversation.input.for(actx)
        if (input === undefined || input === null || typeof input.setDraft !== 'function') {
          return { ok: false, error: '输入框还没挂载，请稍后再点' }
        }
        var snapshot = input.state && typeof input.state.getSnapshot === 'function' ? input.state.getSnapshot() : null
        if (snapshot !== null && snapshot.phase !== undefined && snapshot.phase !== 'plain') {
          return { ok: false, error: '输入框正在处理中，请稍后再点' }
        }
        var text = buildSlowRequest(payload || {})
        var draft = snapshot !== null && typeof snapshot.draft === 'string' ? snapshot.draft : ''
        var next = draft.trim() === '' ? text : draft.replace(/\s+$/, '') + '\n\n' + text
        input.setDraft(next)
        input.submit()
        return { ok: true }
      } catch (error) {
        return { ok: false, error: String((error && error.message) || error) }
      }
    }

    function mount(ctx, slotName, registration, component) {
      ctx.effect(function () {
        var dispose = ctx.slots.inject(slotName, function () {
          return ctx.slots.register(registration, component)
        })
        return function () {
          if (typeof dispose === 'function') dispose()
        }
      })
    }

    var plugin = {
      name: 'dsh-ghd-freedownload',
      // 只硬依赖 slots：conversation / sessions 在点击时惰性获取，
      // 免得某个服务名对不上时整个插件安静地不加载
      inject: ['slots'],
      apply: function (ctx) {
        mount(
          ctx,
          'conversation.input.dock',
          {
            name: 'conversation.input.dock',
            id: 'ghd-freedownload-bar',
            order: 40,
            // 槽位会按会话注入 sessionId；这里顺手把「提醒 AI」绑到当前会话上
            inject: function (sessionId) {
              return {
                sessionId: sessionId,
                onAskAi: function (payload) {
                  return notifyAi(ctx, sessionId, payload)
                },
              }
            },
          },
          DownloadBar
        )
      },
    }

    return plugin
  },
})
