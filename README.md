# Vampir Köylü

Türkçe çok oyunculu oyun: Expo/React Native + FastAPI/WebSocket + SQLite.
Çalıştırmak veya geliştirmek için Emergent hesabı, MongoDB veya AI anahtarı gerekmez.

## Tek komutla bilgisayarda çalıştırma

Docker ve Docker Compose kurulu olmalıdır. Depo kökünde:

```sh
docker compose up --build -d
```

Tarayıcı: **http://localhost:8080**. Sunucu kontrolü: http://localhost:8000/api/.
Arayüz API ve WebSocket isteklerini aynı adresten sunucuya iletir.
Varsayılan portlar yalnızca bu bilgisayardan erişilir.

## Aynı Wi-Fi üzerinden telefonla oynama

Depo kökünde `.env` dosyası oluşturun (örnek IP yerine bilgisayarınızın IP'sini yazın):

```dotenv
WEB_BIND=0.0.0.0
ALLOWED_ORIGINS=http://192.168.1.50:8080,http://localhost:8080
```

`docker compose up -d` çalıştırın. Telefonlardan `http://192.168.1.50:8080`
adresini açın. Aynı Wi-Fi kullanılmalı; gerekirse güvenlik duvarında yalnızca
özel ağ için 8080 portuna izin verin. Bu ayarlar yerel test içindir, internete
port yönlendirmesi yapmayın. Tarayıcı depolaması oturumu korumak için açık olmalıdır.

## Docker olmadan geliştirme

Python 3.12, Node.js 22 ve npm gerekir.

`backend` klasöründe sanal Python ortamı oluşturup etkinleştirin:

```sh
python -m pip install -r requirements-dev.txt
python -m uvicorn server:app --host 127.0.0.1 --port 8000 --workers 1
```

`frontend/.env.example` dosyasını `frontend/.env` olarak kopyalayın. Ardından
`frontend` klasöründe:

```sh
npm ci
npm run web
```

Expo'nun gösterdiği adresi açın (varsayılan 8081). Farklı port kullanılıyorsa
backend ALLOWED_ORIGINS ayarına bu adresi ekleyip sunucuyu yeniden başlatın.

Expo Go ile gerçek cihaz testi için EXPO_PUBLIC_BACKEND_URL bilgisayarın yerel IP'si
olmalı (ör. http://192.168.1.50:8000). Backend'i yerel ağda dinletecek biçimde
başlatın. Telefonda localhost bilgisayarınıza işaret etmez. Native üretim sürümünde
kendi HTTPS sunucu adresinizi ayarlayın ve uygulamayı yeniden derleyin.
EXPO_PUBLIC değişkenlerine gizli anahtar koymayın.

## Veriler ve oturumlar

- Docker'da SQLite dosyası `game-data` kalıcı biriminde `/data/game.sqlite3` yolundadır.
- Docker olmadan varsayılan dosya `backend/data/game.sqlite3`; DATABASE_PATH ile değişir.
- Roller, gece seçimleri, oylar ve oyuncu oturumlarının özetleri durum güncellemelerinden
  önce kaydedilir. Yeniden başlatmada yüklenir; cihazlar anahtarlarıyla yeniden bağlanır.
- Her oyuncunun ayrı rastgele oturum anahtarı vardır. Sunucuda yalnızca SHA-256 özeti
  saklanır. Anahtar URL'ye eklenmez; WebSocket'in ilk mesajında doğrulanır.
- Native cihazda SecureStore, web'de tarayıcı depolaması kullanılır. Tarayıcı verisini
  silmek/başka cihaza geçmek oturumu taşımaz. HTTPS internet yayını için gereklidir.
- Bir anahtar ile yeni bağlantı açılınca eski bağlantı kapatılır; yetkisiz giriş mevcut
  oyuncuyu düşüremez. Oda kodunu bilen herkes lobiye katılabilir.
- X düğmesi ana ekrana döner; mevcut oturum bilgisi cihazda kalır. Bu tam hesap/oturum
  kapatma değildir. Eski, anahtarsız Emergent odaları yeni sunucuda sürdürülemez.
- Tek backend örneği / tek worker çalıştırın. Birden çok süreç canlı bağlantıları paylaşmaz.
  Kalıcı disk olmayan hosting kullanmayın. Oda temizliği ve yüksek trafik için sınırlama
  politikaları henüz yoktur; ilk kullanım küçük, davetli gruplar içindir.

## Yedekleme ve eski geçmişi alma

Çalışan SQLite dosyasını düz kopyalamak yerine tutarlı yedek alın:

```sh
docker compose exec backend python backup.py /data/backup-2026-10-24.sqlite3
docker compose cp backend:/data/backup-2026-10-24.sqlite3 ./backup-2026-10-24.sqlite3
```

Her yedek için yeni dosya adı seçin. Yedekleri ayrıca güvenli başka bir yerde tutun;
oyuncu oturum özetleri ve özel roller içerir. `docker compose down -v` kalıcı veriyi siler.
Geri yüklemeden önce servisleri durdurun ve mevcut verinin yedeğini alın.

GitHub aktarımı eski veritabanını içermez. Emergent'tan **games** koleksiyonunu JSON
dizisi veya JSONL olarak dışa aktarabilirseniz (eski sunucuda aktif oyunlar taşınmaz):

```sh
docker compose cp games.json backend:/tmp/games.json
docker compose exec backend python import_history.py /tmp/games.json
```

Önce yedek alın. Aynı oyun ID'leri ikinci kez eklenmez. Araç yalnızca verilen dosyayı
okur, Emergent'a bağlanmaz. Eski geçmiş dosyası bu çalışmada alınmadı.

## İnternette yayın

Bir Linux sunucu, Docker, alan adı ve HTTPS gerekir. Alan adı sunucunun IP'sine yönelmeli.
Kök `.env` dosyası örneği:

```dotenv
DOMAIN=oyun.example.com
ALLOWED_ORIGINS=https://oyun.example.com
```

```sh
docker compose -f compose.yaml -f compose.production.yaml up --build -d
```

Caddy 80/443 üzerinden HTTPS sağlar ve web servisine iletir. Sunucu güvenlik duvarında
80/443 açılır; 8000 ve 8080 yalnızca loopback'te kalır (WEB_BIND/BACKEND_BIND'i üretimde
0.0.0.0 yapmayın). Sertifika için DNS'in doğru olması ve bu portların erişilebilirliği
şarttır. Bu dosyaların eklenmesi canlı yayın yapıldığı anlamına gelmez.

## Kontroller

Depo kökünde:

```sh
python -m pip install -r backend/requirements-dev.txt
python -m pytest backend/tests -q
```

Testler geçici SQLite dosyaları ve otomatik başlatılan yerel sunucu kullanır.
EXPO_PUBLIC_BACKEND_URL tanımlarsanız entegrasyon testleri o sunucuda test odaları
oluşturur; üretim adresi vermeyin. Gerçek süreç yeniden başlatma testi yalnızca yerelde çalışır.

`frontend` klasöründe:

```sh
npm run typecheck
npm run lint
npm run build:web
```

Python testleri, TypeScript ve web derlemesi çalıştırıldı. Docker imajlarının çalışması,
HTTPS sertifikası ve gerçek Android/iOS cihaz denemesi hedef ortamda doğrulanmalıdır.
Mobil paket kimlikleri korundu; adlarındaki Emergent sözcüğü çalışma zamanı bağımlılığı
oluşturmaz. Mağaza yayını için hesap sahipliği, imzalama ve cihaz testleri ayrıca gerekir.
