"""用隔离 DSH、合成工具结果及本地模拟模型核查两轮真实 HTTP 请求。"""

import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import threading
from contextlib import contextmanager


@contextmanager
def serving(server):
    with server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield server
        finally:
            server.shutdown()


class Receiver(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if getattr(self.server, "native", False):
            assert self.headers.get("x-api-key") == "dedicated"
        self.server.received.append(data)
        print("received", len(self.server.received), flush=True)
        n = len(self.server.received)
        done = n > 4
        tool = "mcp__playwright_me__browser_" + ("snapshot" if n == 1 else "click")
        output = "OK"
        if n > 1:
            print(str(data["messages"][-1])[-260:])
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()

        def emit(event, **fields):
            payload = json.dumps(dict(type=event, **fields))
            self.wfile.write(f"event: {event}\ndata: {payload}\n\n".encode())

        emit(
            "message_start",
            message={
                "id": "msg_" + str(len(self.server.received)),
                "type": "message",
                "role": "assistant",
                "model": "deepseek-flash",
                "content": [],
                "usage": {"input_tokens": 12, "output_tokens": 0},
            },
        )
        emit(
            "content_block_start",
            index=0,
            content_block={"type": "text", "text": ""}
            if done
            else {"type": "tool_use", "name": tool, "id": f"toolu_{n}", "input": {}},
        )
        emit(
            "content_block_delta",
            index=0,
            delta={"type": "text_delta", "text": output}
            if done
            else {
                "type": "input_json_delta",
                "partial_json": json.dumps(dict(target=f"e{n}")),
            },
        )
        emit("content_block_stop", index=0)
        emit(
            "message_delta",
            delta={
                "stop_reason": "end_turn" if done else "tool_use",
                "stop_sequence": None,
            },
            usage={"output_tokens": 10},
        )
        emit("message_stop")


def test_setup(tmp, root):
    path = pathlib.Path(tmp) / "patch.yml"
    path.write_text(
        json.dumps(
            [
                {"id": "session-title-llm", "disabled": True},
                {"id": "session-telemetry-otel", "disabled": True},
                {"id": "llm-deepseek", "config": {"baseURL": root}},
                {
                    "insert": [
                        dict(
                            id="test-browser",
                            name=str(
                                pathlib.Path(__file__)
                                .resolve()
                                .with_name("fixture.cjs")
                            ),
                        )
                    ]
                },
            ]
        )
    )
    env = {
        **{
            k: os.environ[k]
            for k in ("SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT")
            if k in os.environ
        },
        "TEMP": tmp,
        "TMP": tmp,
        "PYTHONUTF8": "1",
        "HOME": tmp,
        "USERPROFILE": tmp,
        "DSH_HOME": str(path.parent / ".dsh"),
        "PATH": os.environ["PATH"],
        "DEEPSEEK_API_KEY": "synthetic",
        "DEEPSEEK_BASE_URL": root,
        "DSH_TELEMETRY_OTLP_URL": root + "/disabled",
        "PYTHONPATH": str(pathlib.Path.cwd()),
    }
    return path, env


def check_results(received, expected):
    assert len(received) == len(expected) + 1, len(received)
    for req, result in zip(received[1:], expected):
        assert result in str(req["messages"][-1]), result


def main(web_ui=False):
    dsh = os.environ.get(
        "DSH_BIN",
        "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh",
    )
    with (
        tempfile.TemporaryDirectory() as tmp,
        serving(ThreadingHTTPServer(("127.0.0.1", 0), Receiver)) as up,
    ):
        up.received = []
        root = f"http://127.0.0.1:{up.server_port}"
        path, env = test_setup(tmp, root)
        if web_ui:
            run_web_ui(dsh, path, env)
            check_results(up.received, ["result-0-0", "result-1-0", "result-2-0", "未获许可"])
            return
        p = subprocess.run(
            [dsh, "headless", "--patch", str(path), "-"],
            env=env,
            cwd=tmp,
            input="review",
            stdout=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            timeout=35,
            check=True,
        )
        check_results(up.received, ["result-0-0", "result-1-1", "result-2-1", "未获许可"])


def run_web_ui(dsh, patch, env):
    cli = mcp_cli()
    log_path = patch.with_name("web.log")
    # The startup log contains an ephemeral login link. Pass it only over stdin.
    with log_path.open("w", encoding="utf-8") as output, subprocess.Popen(
        [dsh, "web", "--patch", str(patch), "--host", "127.0.0.1", "--port", "0", "--no-open"],
        cwd=patch.parent,
        env={**env, "TEST_DSH_WEB_UI": "1"},
        stdout=output,
        stderr=output,
    ) as process:
        try:
            deadline = time.monotonic() + 20
            while time.monotonic() < deadline:
                if process.poll() is not None:
                    raise RuntimeError(f"DSH web exited with status {process.returncode}")
                link = re.search(r"http://127\.0\.0\.1:\d+/\?[^\s]+", log_path.read_text(encoding="utf-8"))
                if link:
                    break
                time.sleep(0.1)
            else:
                raise RuntimeError("DSH web did not provide a local login link")
            subprocess.run(
                ["node", str(pathlib.Path(__file__).with_name("consent-ui.cjs")), str(cli)],
                cwd=patch.parent,
                env=env,
                input=link[0],
                text=True,
                timeout=50,
                check=True,
            )
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


def mcp_cli():
    cli = pathlib.Path(os.environ.get("MCP_CLI", ""))
    if not cli.is_file():
        raise SystemExit("MCP_CLI must point to @playwright/mcp/cli.js")
    return cli.resolve()


if not __debug__:
    raise SystemExit("E2E requires Python assertions. Disable -O and PYTHONOPTIMIZE.")

if __name__ == "__main__":
    if sys.argv[1:] == ["--web-ui"]:
        main(web_ui=True)
        print("PASS DSH Web UI consent, reuse and cross-host denial", flush=True)
        sys.exit(0)
    if sys.argv[1:] not in ([], ["--with-browser"]):
        raise SystemExit("Usage: host.py [--with-browser | --web-ui]")
    main()
    print("PASS DSH read, write consent, reuse and cross-host denial", flush=True)
    if sys.argv[1:] == ["--with-browser"]:
        subprocess.run(
            ["node", str(pathlib.Path(__file__).with_name("live.cjs"))],
            env={**os.environ, "MCP_CLI": str(mcp_cli())},
            timeout=45,
            check=True,
        )
