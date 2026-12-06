"""HTTP control server for TV Hub."""

from __future__ import annotations

import argparse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import logging
from typing import Any
from urllib.parse import urlparse

from .config import HubConfig, load_config
from .remote_ui import render_remote_html
from .wayland import ProcessController

LOGGER = logging.getLogger("tv_hub.server")


def is_valid_http_url(url: str) -> bool:
    """Allow only http:// or https:// URLs."""
    parsed = urlparse(url)
    return parsed.scheme in {"http", "https"} and bool(parsed.netloc)


class TvHubHandler(BaseHTTPRequestHandler):
    """REST + Web Remote handler."""

    server_version = "TVHub/0.1"

    @property
    def hub_config(self) -> HubConfig:
        return self.server.hub_config  # type: ignore[attr-defined]

    @property
    def controller(self) -> ProcessController:
        return self.server.controller  # type: ignore[attr-defined]

    def log_message(self, format: str, *args: Any) -> None:
        LOGGER.info("%s - %s", self.address_string(), format % args)

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _send_html(self, status: int, content: str) -> None:
        raw = content.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_json_body(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        data = json.loads(raw.decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("JSON body must be an object")
        return data

    def do_GET(self) -> None:
        path = urlparse(self.path).path
        if path == "/":
            self._send_html(HTTPStatus.OK, render_remote_html(self.hub_config))
            return
        if path == "/health":
            self._send_json(HTTPStatus.OK, {"ok": True, **self.controller.status()})
            return
        if path == "/modes":
            modes = {
                name: {
                    "label": m.label,
                    "icon": m.icon,
                    "type": m.kind,
                    "url": m.url,
                }
                for name, m in self.hub_config.modes.items()
            }
            self._send_json(HTTPStatus.OK, {"modes": modes})
            return
        self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})

    def do_POST(self) -> None:
        path = urlparse(self.path).path

        if path.startswith("/mode/"):
            mode_name = path.removeprefix("/mode/").strip("/")
            try:
                self.controller.activate_mode(mode_name)
            except KeyError as exc:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
                return
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return
            self._send_json(HTTPStatus.OK, {"ok": True, **self.controller.status()})
            return

        if path == "/display/on":
            ok, msg = self.controller.set_display_power(True)
            code = HTTPStatus.OK if ok else HTTPStatus.INTERNAL_SERVER_ERROR
            self._send_json(code, {"ok": ok, "message": msg, **self.controller.status()})
            return

        if path == "/display/off":
            ok, msg = self.controller.set_display_power(False)
            code = HTTPStatus.OK if ok else HTTPStatus.INTERNAL_SERVER_ERROR
            self._send_json(code, {"ok": ok, "message": msg, **self.controller.status()})
            return

        if path == "/url":
            try:
                body = self._read_json_body()
            except (ValueError, json.JSONDecodeError) as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return
            url = str(body.get("url", "")).strip()
            if not is_valid_http_url(url):
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Field 'url' must be a valid http(s) URL"},
                )
                return
            self.controller.open_url(url)
            self._send_json(HTTPStatus.OK, {"ok": True, **self.controller.status()})
            return

        if path.startswith("/volume/"):
            action = path.removeprefix("/volume/").strip("/")
            ok, msg = self.controller.set_volume(action)
            code = HTTPStatus.OK if ok else HTTPStatus.BAD_REQUEST
            self._send_json(code, {"ok": ok, "message": msg})
            return

        if path.startswith("/media/"):
            action = path.removeprefix("/media/").strip("/")
            ok, msg = self.controller.media_control(action)
            code = HTTPStatus.OK if ok else HTTPStatus.BAD_REQUEST
            self._send_json(code, {"ok": ok, "message": msg})
            return

        self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})


class TvHubServer(ThreadingHTTPServer):
    """HTTP server holding HubConfig and ProcessController."""

    def __init__(
        self,
        config: HubConfig,
        controller: ProcessController,
        bind_address: tuple[str, int] | None = None,
    ) -> None:
        self.hub_config = config
        self.controller = controller
        addr = bind_address or (config.host, config.port)
        super().__init__(addr, TvHubHandler)


def main() -> None:
    parser = argparse.ArgumentParser(description="TV Hub control daemon")
    parser.add_argument("--config", help="Path to config.json", default=None)
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Log commands without spawning Wayland processes",
    )
    parser.add_argument(
        "--no-autostart",
        action="store_true",
        help="Do not automatically launch default_mode on startup",
    )
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )

    config = load_config(args.config)
    controller = ProcessController(config, dry_run=args.dry_run)

    if not args.no_autostart and config.default_mode in config.modes:
        controller.activate_mode(config.default_mode)

    server = TvHubServer(config, controller)
    LOGGER.info("TV Hub listening on http://%s:%s", config.host, config.port)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        controller.stop_current()
        server.server_close()


if __name__ == "__main__":
    main()
