const disconnected = () => Object.assign(new Error('Remote connection closed'), { code: 'unknown' })

export function assistantTimeout() {
  return Object.assign(new Error('Assistant timed out'), { code: 'timeout', stage: 'assistants' })
}

// LF or CRLF JSON. Never substitute malformed bytes in reviewable operations.
export function wire(child, { signal, onMessage, onClose }) {
  let closed = false
  const disconnect = () => close()
  function close(error = child.startupError ?? disconnected()) {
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
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let line = ''
    for await (const data of child.stdout) {
      let start = 0
      for (;;) {
        const end = data.indexOf(0x0a, start)
        try {
          line += decoder.decode(data.subarray(start, end < 0 ? undefined : end), { stream: end < 0 })
          if (line.length > 16 * 1024 * 1024) return disconnect()
          if (end < 0) break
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
