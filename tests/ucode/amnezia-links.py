"""Generate small qCompress exports with synthetic data for the optional CLI test."""
from base64 import b64encode, urlsafe_b64encode
import json
from pathlib import Path
import struct
import sys
import zlib


def link(body):
    data = json.dumps(body).encode()
    return b'vpn://' + urlsafe_b64encode(struct.pack('>I', len(data)) + zlib.compress(data))


def container(name, config):
    return {'container': 'amnezia-' + name, name: {'last_config': json.dumps(config)}}


key = lambda n: b64encode(bytes([n]) * 32).decode()
conf = f"""[Interface]
Address=10.77.0.2/32
PrivateKey={key(3)}
H1=100-199
I1=<b 0xaaff><r 10>
[Peer]
PublicKey={key(5)}
AllowedIPs=0.0.0.0/0
Endpoint=192.0.2.1:51820
"""
profile = {'containers': [
    container('awg', {'config': conf}),
    container('xray', {'outbounds': [{'protocol': 'vless', 'settings': {
        'address': 'vpn.example', 'port': 443, 'id': '00000000-0000-4000-8000-000000000001'}}]}),
    container('shadowsocks', {'server': 'ss.example', 'server_port': 443,
                              'method': 'aes-256-gcm', 'password': 'NEVER'}),
]}
path = Path(sys.argv[1])
(path / 'mixed').write_bytes(link(profile))
(path / 'subscription').write_bytes(link({'auth_data': {'api_key': 'NEVER'}}))
