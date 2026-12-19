#!/usr/bin/env bash
# Jarvis Pi Agent kurulumu (Raspberry Pi OS). Kullanım:
#   curl -fsSL <bu dosyanın adresi> | bash      veya      bash install.sh
set -euo pipefail

DIR="$HOME/jarvis-pi-agent"
PORT="${JARVIS_PI_PORT:-8770}"
TOKEN="${JARVIS_PI_TOKEN:-$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')}"

mkdir -p "$DIR"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
if [ -f "$SCRIPT_DIR/jarvis_pi_agent.py" ]; then
  cp "$SCRIPT_DIR/jarvis_pi_agent.py" "$DIR/"
else
  curl -fsSL https://raw.githubusercontent.com/hasancaglarsonmez-sys/Jarvis/main/pi-agent/jarvis_pi_agent.py \
    -o "$DIR/jarvis_pi_agent.py"
fi

sudo apt-get update -y
sudo apt-get install -y python3-gpiozero python3-zeroconf || true

sudo tee /etc/systemd/system/jarvis-pi.service >/dev/null <<EOF
[Unit]
Description=Jarvis Pi Agent
After=network-online.target
Wants=network-online.target

[Service]
User=$USER
WorkingDirectory=$DIR
Environment=JARVIS_PI_TOKEN=$TOKEN
ExecStart=/usr/bin/python3 $DIR/jarvis_pi_agent.py --port $PORT
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now jarvis-pi.service

IP="$(hostname -I | awk '{print $1}')"
echo ""
echo "✔ Jarvis Pi Agent çalışıyor."
echo "  Adres : http://$IP:$PORT"
echo "  Token : $TOKEN"
echo "Bu iki bilgiyi Jarvis (Windows) Ayarlar > Raspberry Pi veya iPhone uygulamasına girin."
