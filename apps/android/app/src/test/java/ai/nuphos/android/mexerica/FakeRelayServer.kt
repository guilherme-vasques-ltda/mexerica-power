package ai.nuphos.android.mexerica

import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList

/**
 * A stand-in for the server's relay: plain HTTP answers for the call and the terms, and a minimal
 * WebSocket (RFC 6455) for the call's socket. Records what the app sent; never reaches a provider.
 */
class FakeRelayServer(
    private val answer: (method: String, path: String, body: String) -> Pair<Int, String>,
    private val onSocket: FakeRelayServer.() -> Unit = {},
) : AutoCloseable {
    val requests = CopyOnWriteArrayList<String>()
    val headers = CopyOnWriteArrayList<Map<String, String>>()
    val texts = CopyOnWriteArrayList<String>()
    val binaries = CopyOnWriteArrayList<ByteArray>()
    private val server = ServerSocket(0, 10, InetAddress.getByName("127.0.0.1"))
    @Volatile private var out: OutputStream? = null
    val origin = "http://127.0.0.1:${server.localPort}"

    init {
        Thread({
            while (!server.isClosed) {
                val socket = runCatching { server.accept() }.getOrNull() ?: break
                Thread({ runCatching { serve(socket) } }, "fake-relay-conn").apply { isDaemon = true; start() }
            }
        }, "fake-relay").apply { isDaemon = true; start() }
    }

    private fun serve(socket: Socket) {
        val input = DataInputStream(socket.getInputStream())
        val line = readLine(input)
        val head = generateSequence { readLine(input).takeIf(String::isNotEmpty) }
            .associate { it.substringBefore(":").trim().lowercase() to it.substringAfter(":").trim() }
        val (method, path) = line.split(" ").let { it[0] to it[1] }
        val body = ByteArray(head["content-length"]?.toInt() ?: 0).also(input::readFully).decodeToString()
        requests += "$method $path $body".trim()
        headers += head
        val output = socket.getOutputStream()
        if (head["upgrade"]?.lowercase() == "websocket") {
            val accept = Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1")
                .digest((head.getValue("sec-websocket-key") + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").toByteArray()))
            output.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: $accept\r\n\r\n".toByteArray())
            output.flush()
            out = output
            onSocket()
            readFrames(input)
            return
        }
        val (status, text) = answer(method, path, body)
        val bytes = text.toByteArray()
        output.write("HTTP/1.1 $status X\r\nContent-Type: application/json\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray())
        output.write(bytes)
        output.flush()
        socket.close()
    }

    fun sendText(text: String) = frame(0x1, text.toByteArray())
    fun sendBinary(bytes: ByteArray) = frame(0x2, bytes)
    fun closeSocket() = frame(0x8, byteArrayOf(0x03, 0xE8.toByte()))

    @Synchronized private fun frame(opcode: Int, payload: ByteArray) {
        val o = out ?: return
        val head = ByteArrayOutputStream()
        head.write(0x80 or opcode)
        when {
            payload.size < 126 -> head.write(payload.size)
            payload.size < 65536 -> { head.write(126); head.write(payload.size shr 8); head.write(payload.size and 0xFF) }
            else -> error("too large for this fake")
        }
        runCatching { o.write(head.toByteArray()); o.write(payload); o.flush() }
    }

    private fun readFrames(input: DataInputStream) {
        while (true) {
            val b0 = input.read().takeIf { it >= 0 } ?: return
            val b1 = input.read()
            var length = (b1 and 0x7F).toLong()
            if (length == 126L) length = input.readUnsignedShort().toLong()
            else if (length == 127L) length = input.readLong()
            val mask = ByteArray(4).also(input::readFully)
            val payload = ByteArray(length.toInt()).also(input::readFully)
            for (i in payload.indices) payload[i] = (payload[i].toInt() xor mask[i % 4].toInt()).toByte()
            when (b0 and 0x0F) {
                0x1 -> texts += payload.decodeToString()
                0x2 -> binaries += payload
                0x8 -> { closeSocket(); return }
            }
        }
    }

    private fun readLine(input: DataInputStream): String {
        val line = StringBuilder()
        while (true) {
            val c = input.read()
            if (c < 0 || c == '\n'.code) return line.toString().trimEnd('\r')
            line.append(c.toChar())
        }
    }

    override fun close() = server.close()
}
