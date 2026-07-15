# Altnautica Command — `.deb` içeriği

`AltnauticaCommand-0.33.0-amd64.deb` paketinden çıkarılmış **derlenmiş/paketlenmiş**
uygulama. İHA yer kontrol istasyonu + gecekondu hasar tespiti paneli.

- Kurulum, klonlama (model Git LFS ile) ve çalıştırma: **[KURULUM.md](./KURULUM.md)**
- Sistem mimarisi ve değişiklik kaydı: **[MIMARI.md](./MIMARI.md)**

Hızlı başlangıç:

```bash
git lfs install && git clone https://github.com/ye5il/ihapanel.git
cd ihapanel && git lfs pull
cd standalone && npm install                # node_modules depoda yok
PORT=4000 node server.js                    # → http://localhost:4000
```

Lisans: GPL-3.0-only
