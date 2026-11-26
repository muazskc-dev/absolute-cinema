# Salon tasarımı: arayüz yenileme

Tarih: 2026-11-26 · Durum: onay bekliyor · Boyut: proje

## Amaç

Uygulama bugün bir sunucu paneli gibi duruyor. Netflix / Disney+ tarzı, iki kişinin
birlikte film izlediği bir yer gibi hissettirmeli. Mevcut tema (siyah zemin,
siyah-beyaz, Geist yazı tipi) korunur.

Bugün bu hissi yaratanlar: sabit kenar menü, "Developer lab" ve "Profile · LOCAL"
öğeleri, tablo halinde oda geçmişi, izleme ekranındaki `pid` / `IPC` / `HWDEC` /
motor düğmeleri ve hiç görsel olmaması.

## Başarı ölçütü

- Hiçbir ana ekranda motor, IPC, PID, codec gibi teknik terim yok.
- Davet linki gelen biri, motoru başlatmayı bilmeden "kendi kopyanı seç" ile izlemeye başlar.
- Sohbet açıkken video görünmeye ve oynamaya devam eder.
- Bugün çalışan her şey (oda kur/katıl, senkron, sohbet, sonlandır, arşiv, sil) çalışmaya devam eder.

## Kapsam dışı

- Sesli sohbet, URL kaynaklarının senkronu, çevrimiçi durum (presence), isim değiştirme.
- Sunucu veya protokol değişikliği.
- Film bilgisi / afiş servisleri; dışarıya hiçbir veri gönderilmez.
- Ayarlar ekranının yeniden tasarımı.
- Telefon / web sürümü.

Başarısızlık sayılacaklar: yalnızca renk ve köşe değiştiren bir makyaj; sunucunun
bilmediği şeyleri gösteren sahte öğeler ("seni bekliyor", "çevrimiçi" gibi).

## Kısıtlar

- Video, webview'in üstünde duran ayrı bir mpv penceresidir. Videonun üstüne HTML
  çizilemez: kontroller videonun altında, sohbet yanında durur. Diyalog ve menü
  açıldığında video geçici olarak gizlenir (mevcut davranış).
- En küçük pencere 1100×720; düzenler bu boyutta çalışmalı.
- Yeni bağımlılık yok. Mevcut bileşenler, tema değişkenleri ve `motion` kullanılır.
- Erişilebilirlik: klavye ile tam kullanım, görünür odak, WCAG AA kontrast,
  azaltılmış hareket tercihine uyum, görsellerin üstündeki yazı için koyu perde.

## Yaklaşımlar

| | Nasıl | Artısı / eksisi |
|---|---|---|
| **A. Salon (seçilen)** | Üst menü, büyük kapak, film kartları, geniş video + yanında sohbet | İstenen Netflix hissi; en çok ekran işi |
| B. Rave tarzı | Oda ve sohbet merkezde, sade ana sayfa | Sosyal; Netflix hissi zayıf |
| C. Makyaj | Aynı düzen, kartlar, teknik paneller gizli | En hızlı; panel hissi kalır |

Kullanıcı A'yı seçti.

## Ekranlar

### Üst menü (kenar menünün yerine)

Marka adı, **Salon**, **Odalarım**; sağda **Linkle katıl**, **Yeni oda**, ayarlar ve
isim baş harfli avatar. Kenar menü, `Ctrl+B` ve `sidebarCollapsed` tercihi kalkar.
Geliştirici ekranına yalnızca Ayarlar'dan girilir.

### Salon (ana sayfa)

- **Büyük kapak:** en son etkin olan açık oda. Film karesi, oda adı, karşıdaki kişi,
  dosya adı, kalan süre ve ilerleme çubuğu (biliniyorsa). Ana düğme **Birlikte izle**.
  Oda tek kişilikse metin "İkinci kişi bekleniyor", düğme **Davet et**.
- **Açık odalar** sırası: kapaktaki dışında kalan açık odalar, kart olarak.
- **Önceki geceler** sırası: biten odalar. Biten oda yeniden açılamadığı için
  "devam et" vaadi yok; kart yalnızca ayrıntıya ve menüye (arşivle, sil) gider.
- Sıraların sonunda **Yeni oda** kartı.
- Hiç oda yoksa: kapak yerinde karşılama ve "Yeni oda" / "Linkle katıl".

### Odalarım

"Aktif odalar" ve "Oda geçmişi" tek ekranda birleşir: **Açık / Biten / Arşiv**
sekmeleri ve arama; tablo yerine kart ızgarası. Durum ve sıralama açılır listeleri kalkar.

### Davet (bekleme odası)

Ortada tek odak: iki koltuk (biri dolu avatar, biri boş), "Davet linkini gönder" ve
**Linki kopyala**. Altında sohbeti açma ve odayı bitirme/ayrılma. Oda ayrıntıları
paneli ve üç adımlı açıklama kalkar.

### İzleme ekranı

- Üst satır: geri, oda adı, iki avatar, kısa durum metni ("ikiniz de hazır",
  "Bo dosyasını açıyor", "yeniden bağlanılıyor"), davet, oda menüsü.
  Bu ekranda üst menü gizlenir.
- Video kalan alanı doldurur. Altında ilerleme çubuğu ve ortalanmış yuvarlak
  oynat düğmeli kontrol sırası.
- Sağda **sabit sohbet sütunu** (kayan çekmece yerine); `C` ile açılıp kapanır.
  Kapalıyken yeni mesaj sayısı sohbet düğmesinde görünür.
- Sohbette yerel etkinlik satırları: "Bo duraklattı", "Bo ileri sardı". Oynatma
  durumundaki `controllerId`'den üretilir, sunucuya yazılmaz.
- **Sinema modu** (`F`): uygulama tam ekran olur, üst satır ve sohbet gizlenir,
  kontroller altta kalır; `Esc` veya `F` ile çıkılır.
- Motor odaya girince kendiliğinden başlar. Dosya yokken video alanında tek bir
  **Kendi kopyanı seç** düğmesi; farklı dosya uyarısı aynı alanın yanında kalır.
- Motor durdur/yeniden başlat, URL kutusu, oynatma ve oda ayrıntı panelleri bu
  ekrandan kalkar (teknik olanlar geliştirici ekranında zaten var). Motor hata
  verirse anlaşılır bir mesaj ve **Yeniden dene** gösterilir.
- Klavye kısayolları sürer; liste küçük bir yardım açılır penceresine taşınır.

## Film karesi (kapak görseli)

- Odada oynayan videodan mpv'nin kendi ekran görüntüsü komutuyla alınır:
  duraklatınca, odadan çıkınca ve oynarken dakikada bir. Yalnızca açılan dosya
  odanın dosyasıyla eşleşiyorsa alınır.
- Küçük bir JPEG olarak uygulama veri klasörüne, oda kimliğiyle kaydedilir;
  arayüze `data:` URL olarak verilir (CSP değişmez).
- Cihazdan çıkmaz. Oda cihazdan silinince görsel de silinir.
- Güvenlik: oda kimliği Rust tarafında doğrulanır; dosya yolunu arayüz belirleyemez.
- Görsel yoksa ya da alınamazsa: oda adının baş harfiyle sade bir yer tutucu.
- Son konum ve süre, kalan süre/ilerleme için yerel oda kaydında tutulur.

## Dil, isim, görünüm

- Arayüz dili **İngilizce kalır** (bu belgedeki Türkçe metinler anlatım içindir).
- İlk açılışta "Sana ne diyelim?" sorulur (1–40 karakter, protokoldeki
  `DisplayName` ile doğrulanır); kimlik bu isimle oluşturulur. Sunucuya ulaşılamazsa
  yazılan isim korunur, hata ve **Yeniden dene** gösterilir. Mevcut kimlikler olduğu gibi kalır.
- Çalışmayan **Voice** düğmesi ve paneli gizlenir.
- Aynı renk değişkenleri; kartlarda daha yuvarlak köşe, ana eylemlerde hap düğme,
  kart üzerine gelince hafif büyüme. Eski demo metinleri, `DemoBadge` ve kullanılmayan
  `defaultPasswordProtection` tercihi silinir.

## Uygulama sırası

1. Kabuk: üst menü, kart bileşeni, Salon, Odalarım.
2. İzleme ekranı: otomatik motor, sabit sohbet, kontroller, sinema modu.
3. Davet ekranı, isim sorma, metin temizliği.
4. Film karesi.

## Doğrulama

Tip kontrolü, derleme, paket testleri; Rust tarafında kimlik doğrulaması için test.
Her aşamadan sonra gerçek uygulamada ekran görüntüsü ve sahte ikinci katılımcıyla
senkron + sohbet kontrolü; 1100×720 ve klavye ile gezinme denetimi. Masaüstü
arayüzünde test altyapısı yok; bu iş için eklenmez.

## Uygulayana bırakılanlar

Bileşen ve dosya bölünmesi, tam ölçüler, geçiş süreleri, yer tutucunun görünümü,
kare yakalamanın Rust arayüzü, sinema modunun pencere API'si ayrıntıları
(gerekirse tek bir Tauri pencere izni eklenir).
