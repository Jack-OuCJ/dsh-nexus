const disconnected = () => Object.assign(new Error('Remote connection closed'), { code: 'unknown' })

// A single LF-delimited JSON stream. Handlers must not wait for a future frame.
export function wire(child, { signal, onMessage, onClose }) {
  let closed = false
  const disconnect = () => close()
  function close(error = disconnected()) {
    if (closed) return
    closed = true
    signal?.removeEventListener('abort', disconnect)
    child.stdin.destroy()
    child.stdout.destroy()
    if (child.exitCode == null && child.signalCode == null) child.kill('SIGKILL')
    onClose(error)
  }
  function send(frame) {
    if (closed) return false
    child.stdin.write(JSON.stringify(frame) + '\n')
    return true
  }

  child.on('error', disconnect)
  child.stdin.on('error', disconnect)
  child.stderr?.on('error', disconnect).resume()
  signal?.addEventListener('abort', disconnect, { once: true })
  if (signal?.aborted) disconnect()
  else read().catch(disconnect)

  async function read() {
    let line = ''
    for await (const data of child.stdout.setEncoding('utf8')) {
      let start = 0
      for (;;) {
        const end = data.indexOf('\n', start)
        line += data.slice(start, end < 0 ? undefined : end)
        if (line.length > 16 * 1024 * 1024) return disconnect()
        if (end < 0) break
        try {
          const frame = JSON.parse(line)
          if (!frame || typeof frame !== 'object' || Array.isArray(frame)) throw new Error()
          await onMessage(frame)
        } catch {
          return close(Object.assign(new Error('Invalid remote protocol'), { code: 'protocol' }))
        }
        if (closed) return
        line = ''
        start = end + 1
      }
    }
    disconnect()
  }
  return { send, close }
}
