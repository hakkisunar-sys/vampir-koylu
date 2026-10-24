# Vampir Köylü

Türkçe, gerçek zamanlı çok oyunculu oyun. Mobil/web arayüzü Expo ve React Native,
oyun sunucusu FastAPI/WebSocket, biten oyunların geçmişi MongoDB kullanır.
Geliştirme ve çalıştırma için Emergent hesabı veya anahtarı gerekmez.

## Bilgisayarda başlatma

Gerekenler: Docker Compose, Node.js 22 ve npm.

1. Depo kökünde `docker compose up --build -d` çalıştırın.
2. `http://localhost:8000/api/` adresinde `ok: true` yanıtını kontrol edin.
3. `frontend/.env.example` dosyasını `frontend/.env` olarak kopyalayın.
4. `frontend` klasöründe `npm install`, ardından `npm run web` çalıştırın.
5. Expo'nun gösterdiği yerel adresi açın.

İlk kurulum npm kilit dosyası üretir; doğrulanan kilit dosyası daha sonra depoya
eklenmelidir. Henüz frontend üretim derlemesi doğrulanmış değildir.

## Gerçek telefon ile test

Telefon ve bilgisayar aynı yerel ağda olmalıdır.
`frontend/.env` içindeki EXPO_PUBLIC_BACKEND_URL değerini bilgisayarınızın
yerel IP adresi olarak ayarlayın: örneğin `http://192.168.1.50:8000`.
Telefondaki localhost bilgisayarınıza işaret etmez.

Sunucunun yerel ağdan erişilmesi için depo kökünde `.env` dosyasına
`BACKEND_BIND=0.0.0.0` yazın ve `docker compose up -d` ile yeniden oluşturun.
Bu ayarı yalnızca güvendiğiniz yerel ağda kullanın; 8000 portunu internete açmayın.
Ardından `frontend` içinde `npm start` çalıştırıp Expo Go ile QR kodunu tarayın.
Sunucu adresi değiştiğinde Expo'yu yeniden başlatın; dağıtılan uygulama için yeniden
derleme gerekir. EXPO_PUBLIC değişkenlerine parola veya gizli anahtar koymayın.

## Docker olmadan sunucu

Python 3.11 ve erişilebilir bir MongoDB gerekir. `backend` klasöründe:

```sh
python -m venv .venv
# Ortamı işletim sisteminize göre etkinleştirin.
python -m pip install -r requirements.txt
# .env.example dosyasını .env olarak kopyalayın ve MongoDB adresini ayarlayın.
python -m uvicorn server:app --host 127.0.0.1 --port 8000 --workers 1
```

## Testler

Yerel sunucu ve MongoDB çalışırken `backend` içinde:

```sh
python -m pip install -r requirements-dev.txt
python -m pytest tests/test_vampir_game.py -q
```

Testlerin varsayılan hedefi localhost'tur; Emergent'a istek göndermez.
Uzak test sunucusu için EXPO_PUBLIC_BACKEND_URL belirtilebilir. Testler oda ve
oyun geçmişi oluşturur; üretim veritabanına karşı çalıştırmayın.

## Dağıtım ve veri taşıma

- WebSocket destekleyen kendi sunucunuzda backend ve MongoDB'yi çalıştırın.
- İnternete açmadan önce HTTPS/WSS ve erişim kontrolleri hazırlanmalıdır.
- Mobil istemcinin EXPO_PUBLIC_BACKEND_URL değerini kendi HTTPS adresinize ayarlayın.
- MongoDB verisi Docker'ın mongo-data biriminde saklanır. `down -v` veriyi siler.
- GitHub aktarımı mevcut Emergent veritabanını taşımaz. Eski oyun geçmişi
  isteniyorsa ayrıca dışa aktarılıp yeni MongoDB'ye alınmalıdır.
- Bu dosyalar yerel bağımsız kurulum içindir; canlı sunucu veya mağaza yayını yapılmaz.

## Mevcut sınırlar — yayından önce

Aktif odalar RAM'dedir. Sunucu yeniden başlatılınca devam eden oyunlar kaybolur;
yalnızca tamamlanan oyunların geçmişi MongoDB'ye yazılır. Tek worker/tek backend
örneği kullanın; yatay ölçekleme veya otomatik uyku oyunları kesebilir.

Oyuncu kimliği public oda yanıtında bulunuyor ve WebSocket bu kimliği kabul ediyor.
İnternet yayını öncesinde ayrı gizli oturum belirteçleriyle kimlik doğrulama gerekir.
CORS tek başına bu açığı kapatmaz. Bu kurulum herkese açık üretim yayını değildir.

Mobil paket kimlikleri değiştirilmedi: bu kimliklerdeki Emergent sözcüğü bir
çalışma zamanı bağımlılığı değildir; mevcut kurulum/yayın kimliği korunur.
Mağaza imzalama ve Expo/EAS hesap sahipliği yayın aşamasında ayrıca kontrol edilir.
