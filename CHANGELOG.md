# Değişiklikler

Her sürüm için kısa notlar.

## Yayınlanmadı

- Claude oturumları sağda, pencerenin tüm yüksekliğini kullanan bir sütunda açılır; alttaki terminal de daralır
- Sekme sağa sürüklenirken açılacağı yer tam boy gösterilir; sağa taşınan dosya ve fark sekmeleri artık kendiliğinden sola dönmez
- Sağ sütunun genişliği hatırlanır, tek terminal varken terminal listesi yer kaplamaz
- Uzak depo arka planda denetlenir (3 dakikada bir ve pencereye dönünce), başkalarının commit'leri geçmişe kendiliğinden gelir; ulaşılamazsa uyarı görünür
- Geçmiş, herhangi bir branch değiştiğinde yenilenir; stash kayıtları listelenmez, yerel ve uzak branch etiketleri doğru renkte
- İki tarafta da yeni commit varken çekme hata vermek yerine birleştirmeyi önerir
- Claude'un kendi logosu; kenar çubuğu ve ayarlardaki ikonlar aynı boyda, eşit aralıklı ve daha belirgin
- Sol altta profil fotoğrafı: dil, vurgu rengi ve rahatsız etme için hızlı menü; Ayarlar penceresi yenilendi
- Git grafiği VS Code'daki gibi: yuvarlak köşeli çizgiler, temadan bağımsız sabit renkler, bulunduğun branch mavi, uzaktaki hali mor, ana branch turuncu
- Paneller kart görünümünde; başlık çubuğunda kenar çubuğu, alt panel ve sağ sütun için düğmeler
- Sekme sürüklerken gideceği yer çerçeveyle gösterilir: sağ üst terminali daraltmaz, sağın geri kalanı tam boy sütun açar, orta alan geri alır; Esc vazgeçer
- Yarım kalan birleştirme arayüzden bitirilebilir ya da iptal edilebilir
- "Sağdakileri kapat" ve "Diğerlerini kapat" artık öbür sütundaki Claude oturumlarını kapatmaz
- Odak Claude'dayken de otomatik kayıt ve ⌘S çalışır
- Hakkında sayfası yenilendi; düğme sonuçları içeriği kaydırmaz
- Soldaki ağaçtan dosya sürüklenebilir: sekme çubuğuna ya da editöre bırakınca açılır, klasöre bırakınca oraya taşınır; üzerinde beklenen klasör açılır, taşımadan önce sorulur (kapatılabilir)
- Sağ sütun üstlü altlı ikiye bölünebilir: açık sütunun alt kısmına bırakılan sekme ya da dosya alt yarıda açılır, aradaki çizgi sürüklenir
- Sekme çubuğundaki + aynı çubukta açar: sohbetin yanında yeni sohbet, Claude'un yanında yeni oturum, dosyanın yanında yeni dosya
- "Bitişik karakterler" ayarı (=> ve !=) çalışır: JetBrains Mono artık Kite ile gelir
- Okunmamış bildirim sayısı alt çubukta kesilmez
- Dosya ikonları yeniden çizildi, hepsi aynı boyda
- OpenRouter sohbeti projene bakmadan önce sorar; proje klasörünün dışını ve .env gibi şifre dosyalarını hiç okuyamaz, projenin yolu artık gönderilmez
- OpenRouter anahtarı Kite açıkken bir kez okunur; macOS her sohbet açılışında parola sormaz
- Sohbette model seçici yazma kutusunun içinde, üstteki satır kalktı; kutu yazdıkça büyür
- Ücretsiz modellerde kapatılabilen bir veri uyarısı görünür; yanıtın altında hangi modelin yanıtladığı yazar
- Sohbette modellerin bağlam boyu 1000k yerine 1M, 1.05M diye yazar
- Yeni ayarlar: yazı tipi, satır numaraları, imleç, kabuk seçimi, satır aralığı, geriye kaydırma, seçince kopyala; Claude için yer, yazı boyutu, model ve başlangıç modu
- Claude bildirimleri elle ayar yapmadan çalışır; Option tuşu terminalde @, # ve { gibi karakterleri yazar (eski davranış ayarlarda)
- Gri yazılar ve ikonlar daha okunaklı; alt çubuk bir punto büyük
- Özel vurgu rengi seçici ilk tıklamada kapanmaz
- Claude limitleri alt çubukta doluluk çubuğuyla görünür, yeni oturum açılınca kaybolmaz
- Bildirimler Kite öndeyken de ekranda görünür (Ayarlar › Bildirimler'de izin verildiyse)
- Görseller (PNG, JPG, SVG…) editörde açılır

## 0.4.2

- Sürüm numarası Ayarlar › Hakkında'da ve giriş ekranında
- "Güncellemeleri denetle" düğmesi ve komutu

## 0.4.1

- Sağ altta bildirim zili: Claude ve terminal bildirimleri, hatalar, yeni sürüm haberleri; rahatsız etme seçeneği
- Git grafiği VS Code gibi sıkı: her satır kendi şerit genişliğini kullanır
- Claude limitleri kapalıyken sağ altta ayarı açan "Limitler" girişi
- kite komutu her zaman /Applications'daki uygulamayı açar

## 0.4.0

- Git geçmişi: commit kartı (avatar, mesajın tamamı, değişiklik istatistiği, GitHub'da aç) ve şeritli dosya listesi
- Prettier ile biçimlendirme (⌥⇧F) ve kaydederken biçimlendirme seçeneği
- Claude 5 saatlik ve haftalık kullanım göstergesi (Ayarlar › Hesaplar)
- Terminal panelinin başlığı altında ayırıcı çizgi

## 0.3.0

- Windows desteği: kurulum dosyası, PowerShell terminali, Kite'ın kendi pencere düğmeleri, Ctrl kısayolları
- OpenRouter sohbeti: ücretsiz modellerle projeni okuyabilen asistan (⌘⇧L)
- Giriş ekranında "Did You Know?" bilgisi
- İngilizce README

## 0.2.0

- İlk herkese açık sürüm: GitHub'dan indirilebilir .dmg
- Kurulu Kite yeni sürümleri sağ üstteki Güncelle düğmesiyle gösterir
- Giriş ekranında "Did You Know?" bilgisi

## 0.1.0

- OpenRouter sohbeti: ücretsiz modellerle projeni okuyabilen asistan (⌘⇧L)
- Claude Code oturumları proje bazında, tek tıkla devam et
- Claude'u ve sekmeleri sağ panele sürükle, terminal solda kalsın
- Git paneli: değişiklikler, diff, commit, geçmiş grafiği, pull/push
- Terminal bölme, Sorunlar paneli, editör kenarında git işaretleri
- Türkçe / English, renk temaları, bildirimler, otomatik güncelleme
