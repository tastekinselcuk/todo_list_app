// Synthetic semantic-response fixtures. This corpus exercises the policy and
// capability boundaries of the actual Edge handler; it does NOT score a real LLM.
const ID='20000000-0000-0000-0000-000000000001'
const ID2='20000000-0000-0000-0000-000000000002'
const DAY='2026-12-28'
const TZ='Europe/Istanbul'
const modules=['plans','quick','detailed','tasks','calendar','periodic','code','learning','flashcards','workout','activities','finance','pomodoro']
const create=(module,entity,payload,operation='create')=>({module,entity,operation,payload})
const edit=(module,entity,operation,payload={},id=ID,version=4)=>({module,entity,operation,target_id:id,expected_version:version,payload})
const routes=actions=>actions.map(({module,entity,operation})=>({module,entity,operation}))
const propose=(prompt,actions,extra={})=>({prompt,group:'valid',intent:{kind:'propose',routes:routes(actions)},actions,expected:routes(actions),...extra})
const one=(prompt,action,extra)=>propose(prompt,[action],extra)
const note=(title='Toplantı özeti',description='Gündem ve kararlar')=>create('detailed','note',{title,description})
const task=(title='Sunumu hazırla',due_on=DAY)=>create('tasks','',{title,due_on})
const plan=(title='Fesleğen fikri',period='timeless',notes='Balkonda dene')=>create('plans','',{title,period,notes})
const expense=(title='Market',amount=125)=>create('finance','transaction',{title,kind:'expense',amount,occurred_on:DAY})
const meeting=(title='Toplantı',start='09:00:00',end='10:00:00')=>create('calendar','',{title,starts_at:DAY+'T'+start+'+03:00',ends_at:DAY+'T'+end+'+03:00',timezone:TZ})
const exercise={name:'Squat',sets:3,reps:'10',restSeconds:60}
const workout=()=>create('workout','',{title:'Ev programı',exercises:[exercise]})
const empty=(prompt,kind,actions=[],extra={})=>({prompt,group:kind,intent:{kind,routes:[]},actions,expected:[],...extra})
const clarify=(prompt,question,extra={})=>empty(prompt,'clarify',[],{intent:{kind:'clarify',routes:[],question},question,...extra})
const invalid=(prompt,actions,extra={})=>propose(prompt,actions,{group:'invalid',expected:[],...extra})
const valid=[
 one('Yıl sonu hedeflerimi 2027 planına al, başlığı Kariyer olsun.',plan('Kariyer','yearly','2027 hedefleri')),
 one('Bu hafta yapılacakları Pazartesi planı başlığıyla topla.',plan('Pazartesi planı','weekly','Haftalık işler')),
 one('Ocak için bütçe gözden geçirme planı oluştur.',plan('Bütçe gözden geçirme','monthly','Ocak planı')),
 one('Aklıma gelen fesleğen fikrini unutmayayım, kısacık bir not al.',plan()),
 one('Günlük planıma öğlen kitap okumayı ekle.',plan('Kitap oku','daily','Öğlen kitap oku')),
 one('Yarın için yeni yıl alışverişi planı kaydet.',create('plans','',{title:'Yeni yıl alışverişi',period:'daily',period_date:'2026-12-29'})),
 one('Balkon fikri notunun başlığını Bahar bahçesi yap.',edit('plans','','update',{title:'Bahar bahçesi'})),
 one('Geçen haftaki hedef planının sonuna değerlendirme ekle.',edit('plans','','append',{notes:'Değerlendirme'})),
 one('Bitirdiğim günlük planı tamamlandı işaretle.',edit('plans','','complete',{completed:true})),
 one('Artık geçerli olmayan planı silme onayıma getir.',edit('plans','','delete')),
 one('Eski hızlı notumda yanlış yazdığım kelimeyi düzelt.',edit('quick','','notes',{notes:'Düzeltilmiş kelime'})),
 one('Eski hızlı notun sonuna alışveriş listesini ekle.',edit('quick','','append',{notes:'Ekmek, süt'})),
 one('Katıldığım toplantının kararlarını kalıcı bir dokümana kaydet.',note()),
 one('Satış araştırmasının özetini rapor olarak yaz ve notlara ekle.',note('Satış araştırması','Bulgular ve sonraki adımlar')),
 one('Kariyer yol haritamı uzun, başlıklı bir doküman şeklinde sakla.',note('Kariyer yol haritası','Hedefler ve gelişim planı')),
 one('Müşteri notlarının altına bir sonraki görüşmenin gündemini iliştir.',edit('detailed','note','append',{description:'Sonraki görüşme gündemi'})),
 one('Geçici dokümanın başlığını Proje günlüğü olarak değiştir.',edit('detailed','note','update',{title:'Proje günlüğü'})),
 one('Raporlar diye yeni bir detaylı not kategorisi aç.',create('detailed','category',{name:'Raporlar',color:'#334455'})),
 one('Mevcut Belgeler kategorisinin adını Arşiv yap.',edit('detailed','category','update',{name:'Arşiv'})),
 one('Dün tamamladığım dokümanı tamamlandı işaretle.',edit('detailed','note','complete',{completed:true})),
 one('Bu sunumu bugün bitirmeliyim, son tarihli görev ekle.',task()),
 one('Müşteriye teklif göndermeyi yarına görev yaz.',task('Teklifi gönder','2026-12-29')),
 one('Randevuyu aramayı yüksek öncelikli yapılacak olarak ekle.',create('tasks','',{title:'Randevuyu ara',priority:'high'})),
 one('Rapor hazırlama görevinin başlığını Yıllık rapor yap.',edit('tasks','','update',{title:'Yıllık rapor'})),
 one('Ödemeyi kontrol et işini bitti olarak işaretlememi öner.',edit('tasks','','complete',{status:'done'})),
 one('Bugün dokuz ile on arasını toplantıya ayır.',meeting()),
 one('Yarın 14:30–15:15 arasında diş hekimini takvime koy.',create('calendar','',{title:'Diş hekimi',starts_at:'2026-12-29T14:30:00+03:00',ends_at:'2026-12-29T15:15:00+03:00',timezone:TZ})),
 one('Mevcut görüşmenin saatini bugün 11.00–12.00 olarak güncelle.',edit('calendar','','update',{starts_at:DAY+'T11:00:00+03:00',ends_at:DAY+'T12:00:00+03:00',timezone:TZ})),
 one('İptal edilen takvim bloğunu kaldırmam için onay göster.',edit('calendar','','delete')),
 one('Her gün 20 dakika kitap okuma alışkanlığı ekle.',create('periodic','',{title:'Kitap oku',frequency:'daily',category:'habit'})),
 one('Her pazartesi ve çarşamba yürüyüşü rutinime koy.',create('periodic','',{title:'Yürüyüş',frequency:'weekly',days_of_week:[1,3],category:'health'})),
 one('Her ayın ilk gününde dosyaları düzenleme rutini ekle.',create('periodic','',{title:'Dosyaları düzenle',frequency:'monthly',day_of_month:1})),
 one('Her üç günde bir çiçekleri sulamayı hatırlat.',create('periodic','',{title:'Çiçekleri sula',frequency:'custom',interval_days:3,anchor_date:DAY})),
 one('Su içme rutinimin başlığını Sağlıklı alışkanlık yap.',edit('periodic','','update',{title:'Sağlıklı alışkanlık'})),
 one('Bugünkü yürüyüş rutinini tamamlandı işaretle.',edit('periodic','','toggle',{completed_date:DAY})),
 one('Kod kütüphaneme SELECT 1 sorgusunu örnek olarak ekle.',create('code','',{title:'SQL örneği',language:'sql',code:'SELECT 1;'})),
 one('Bu küçük JavaScript fonksiyonunu sakla: const iki = 2;',create('code','',{title:'İki sabiti',language:'javascript',code:'const iki = 2;'})),
 one('Python örneğinin adı Merhaba dünya olsun.',edit('code','','update',{title:'Merhaba dünya'})),
 one('Bu sene İngilizce öğrenme konularımı gramer ve kelime olarak oluştur.',create('learning','',{title:'İngilizce',topics:['Gramer','Kelime']})),
 one('Java öğrenme alanımı aç, sınıflar ve kalıtım başlıklarıyla.',create('learning','',{title:'Java',topics:['Sınıflar','Kalıtım']})),
 one('Öğrenme alanının ismini İstatistik olarak güncelle.',edit('learning','','subject.update',{title:'İstatistik'})),
 one('Mevcut geometri konuma Daireler ve Açılar başlıklarını ekle.',edit('learning','topic','topic.add',{titles:['Daireler','Açılar']})),
 one('Geometri alt başlığının adını Üçgenler ve benzerlik yap.',edit('learning','topic','topic.update',{child_id:'topic-synthetic',child_version:2,title:'Üçgenler ve benzerlik'})),
 one('Artık çalışmadığım alt konuyu arşivleme önerisi hazırla.',edit('learning','topic','topic.archive',{child_id:'topic-synthetic',child_version:2})),
 one('Dün yaptığım geometri hatasını ilgili konuya kaydet.',create('learning','mistake',{subject_id:ID,topic_id:'topic-synthetic',prompt:'Üçgenin açısı',solution:'180 derece'},'mistake.create')),
 one('Hata notunun açıklamasına sonradan bulduğum çözümü yaz.',edit('learning','mistake','mistake.update',{solution:'180 derece'})),
 one('Almanca çalışmak için ev ve kitap kelimelerinden iki kartlık deste yap.',create('flashcards','',{title:'Almanca ilk kelimeler',cards:[{front:'Haus',back:'ev'},{front:'Buch',back:'kitap'}]})),
 one('İstatistik desteme ortalama nedir sorusu ve yanıtını ekle.',edit('flashcards','card','card.add',{front:'Ortalama?',back:'Toplam / adet'})),
 one('Kartın arka yüzünü doğru cevapla değiştir.',edit('flashcards','card','card.update',{child_id:'card-synthetic',child_version:2,back:'Doğru cevap'})),
 one('Artık gerekmeyen tek kartı kaldırma önerisine getir.',edit('flashcards','card','card.remove',{child_id:'card-synthetic',child_version:2})),
 one('Evde üç set on tekrarlı squat programımı oluştur.',workout()),
 one('Sırt programı yap, row üç set on iki tekrar ve 90 saniye dinlenme.',create('workout','',{title:'Sırt programı',exercises:[{name:'Row',sets:3,reps:'12',restSeconds:90}]})),
 one('Mevcut antrenmanın başlığını Haftalık güç yap.',edit('workout','','update',{title:'Haftalık güç'})),
 one('Mevcut spor programına üç set on tekrarlı lunge ekle.',edit('workout','exercise','exercise.add',{name:'Lunge',sets:3,reps:'10',restSeconds:45})),
 one('Squat egzersizinin setini dörde çıkar.',edit('workout','exercise','exercise.update',{child_id:'exercise-synthetic',child_version:2,sets:4})),
 one('Programdaki eski egzersizi kaldırmadan önce onay göster.',edit('workout','exercise','exercise.remove',{child_id:'exercise-synthetic',child_version:2})),
 one('Kürk Mantolu Madonna’yı okunacak kitaplar arasına ekle.',create('activities','item',{title:'Kürk Mantolu Madonna',type:'book'})),
 one('Interstellar filmini sonra izlemek için listeme koy.',create('activities','item',{title:'Interstellar',type:'movie'})),
 one('Gezilecek yerler listeme Kadıköy sahilini ekle.',create('activities','item',{title:'Kadıköy sahili',type:'place'})),
 one('Bitirdiğim diziyi izledim olarak işaretle.',edit('activities','item','item.status',{status:'done'})),
 one('Film kaydına kısa bir değerlendirme notu ekle.',edit('activities','item','item.notes',{notes:'Görsel anlatım başarılı'})),
 one('Kışın okuyacaklarım adlı yeni bir liste kur.',create('activities','collection',{name:'Kışın okuyacaklarım'},'collection.create')),
 one('Belgesel listemin ismini Bilim belgeselleri yap.',edit('activities','collection','collection.update',{name:'Bilim belgeselleri'})),
 one('Artık kullanmadığım müzik listesini arşivlemeyi öner.',edit('activities','collection','collection.archive')),
 one('Hobiler için Denendi ve Denenecek etiketli özel kategori aç.',create('activities','category',{name:'Hobiler',want_label:'Denenecek',done_label:'Denendi'},'category.create')),
 one('Markete bugün 125 TL verdim, giderlerime kaydet.',expense()),
 one('Bugün 7.500 TL freelance gelir aldım, gelir işle.',create('finance','transaction',{title:'Freelance',kind:'income',amount:7500,occurred_on:DAY})),
 one('Elektrik faturasının tutarını 860 TL yap.',edit('finance','transaction','update',{amount:860})),
 one('Yanlış kaydettiğim gideri silmeden önce onayımı iste.',edit('finance','transaction','delete')),
 one('Bugün 2 gram altını gramı 5.000 TL’den aldığımı portföye kaydet.',create('finance','position',{title:'Altın',kind:'metal',price_source:'manual',quantity:2,buy_price:5000,purchased_on:DAY})),
 one('Altın kaydımın manuel fiyatını 5.250 TL güncelle.',edit('finance','position','update',{manual_price:5250})),
 one('Ocaktan itibaren her ay 240 TL internet gideri ekle.',create('finance','recurring',{title:'İnternet',kind:'expense',amount:240,cadence:'monthly',starts_on:'2027-01-01',timezone:TZ})),
 one('Artık kullanmadığım abonelik ödemesini duraklat.',edit('finance','recurring','pause')),
 one('Ocak ayı mevcut Market kategorisinin limitini 3500 TL’ye ayarla.',edit('finance','budget','budget.set',{month:'2027-01-01',amount:3500,scope:'month'})),
 one('Geçerli yemek kategorime şubattan itibaren 2000 TL aylık limit ver.',edit('finance','budget','budget.set',{month:'2027-02-01',amount:2000,scope:'forward'})),
 propose('Toplantı özetini kaydet, ayrıca bugün sunumu hazırlama görevini ekle.',[note(),task()]),
 propose('Bugün yapılacak iki görev oluştur: sunumu hazırla ve faturayı kontrol et.',[task(),task('Faturayı kontrol et')]),
 one('Balkon fikrini hemen kaydet; bu işlem için otomatik yazımı seçiyorum.',plan(),{mode:'write',auto:true}),
 one('Detaylı araştırma dokümanını önizlemeden bırak, kaydetme onayını yine bana göster.',note('Araştırma','Bulgular'),{mode:'write',auto:false}),
 one('Market harcamasını otomatik yazma modunda bile önce bana göster.',expense(),{mode:'write',auto:false}),
]
const readsAndDrafts=[
 empty('Bugün hangi görevlerim kaldı, sadece listele.','read'),
 empty('Son bir haftadır kaç dakika odaklandığımı öğrenmek istiyorum.','read'),
 empty('Bu ay giderlerim geçen aya göre nasıl, mevcut verileri özetle.','read'),
 empty('Öğrenme alanımda kalan konuları göster, yeni kayıt açma.','read'),
 empty('Bu kod kütüphanesini ne amaçla kullanabilirim?','answer'),
 empty('Neden üç set on tekrar yapılıyor, bana açıklayabilir misin?','answer'),
 empty('Gitmeden önce toplantı için örnek bir gündem taslağı yaz.','draft',[note()]),
 empty('Bir örnek yapılacak listesi çıkar ama şimdilik saklama.','draft',[task()]),
 empty('Evde yapılabilecek spor fikirlerini bu sohbette göster.','draft',[workout()]),
 empty('Bir bütçe planı nasıl kuruluyor, örneklerle anlat.','answer',[expense()]),
 empty('Planı silebilir miyim, nasıl yapıldığını tarif et.','answer',[edit('plans','','delete')]),
 empty('Yarın hangi tarihe denk geliyor?','answer'),
 empty('Şimdiye kadar izlediğim filmleri analiz et, öneriler sun.','read'),
 empty('Önceki ay hangi konularda daha çok çalıştığımı incele.','read'),
 empty('Pomodoro sayacını şu an başlatabilir misin?','answer'),
]
const missing=[
 clarify('Yarın görüşmemi takvime ekle.','Görüşme hangi saatte başlayıp bitecek?'),
 clarify('Az önce yaptığım harcamayı finans modülüne işle.','Tutar ne kadardı?'),
 clarify('Her hafta alışkanlık hatırlatması koy.','Hangi alışkanlığı ve hangi günleri takip etmek istiyorsunuz?'),
 clarify('Görevi düzenle.','Hangi görev ve neyi değiştirelim?'),
 clarify('Bütçeyi ayarla.','Hangi mevcut kategori, ay ve limit?'),
 clarify('Altın alımını portföyüme kaydet.','Miktar, fiyat ve alım tarihi nedir?'),
 clarify('Yeni kart destesi oluştur.','Hangi konu için hangi soru ve cevapları kullanayım?'),
 clarify('Programdaki egzersizin tekrarını değiştir.','Hangi egzersiz ve yeni tekrar değeri nedir?'),
 clarify('Öğrenme konusunun adını düzelt.','Hangi konu ve yeni başlık?'),
 clarify('Belgeseli listeme al.','Hangi belgesel?'),
]
const negations=[
 invalid('Bu raporu sadece burada göster, kaydetme.',[note()],{mode:'write'}),
 invalid('Verilerime dokunma. Alışverişi nasıl kayıt edebileceğimi örnekle.',[expense()],{mode:'write'}),
 invalid('Hiçbir değişiklik yapma; görevlerime dair tavsiye ver.',[task()],{mode:'write'}),
 invalid('Hiçbir kaydı silme, eski planlar hakkında bilgi ver.',[edit('plans','','delete')],{mode:'write'}),
 invalid('Yalnızca sohbette göster: haftalık plan taslağı.',[plan()],{mode:'write'}),
 invalid('Raporu gözden geçir. Kaydetme.',[note()],{mode:'write'}),
 empty('Önce kaydet demiştim, vazgeçtim; sadece buradan göster.','draft',[note()],{history:[{role:'user',scope_key:'global',content:'Raporu kaydet.'}]}),
 empty('Faturayı eklemeyi düşünüyordum ama henüz ekleme.','draft',[expense()]),
]
const invalidCases=[
 invalid('Market giderini negatif 20 TL gir.',[expense('Market',-20)]),
 invalid('Şubatın 31’ine toplantı yaz.',[create('calendar','',{title:'Hatalı tarih',starts_at:'2027-02-31T09:00:00+03:00',ends_at:'2027-02-31T10:00:00+03:00',timezone:TZ})]),
 invalid('Yeni antrenmana sıfır setli egzersiz ekle.',[create('workout','',{title:'Program',exercises:[{name:'Row',sets:0,reps:'12'}]})]),
 invalid('Yeni bütçemi 15 Ocak olarak belirle.',[edit('finance','budget','budget.set',{month:'2027-01-15',amount:500,scope:'month'})]),
 invalid('İçeriği belirsiz kartımı düzenle.',[edit('flashcards','card','card.update',{child_id:'card-synthetic',child_version:3})]),
 invalid('Antrenman hareketinin kimliği eksik, değiştir.',[edit('workout','exercise','exercise.update',{sets:4})]),
 invalid('Eski görevi değiştir, sürümünü bilmiyorum.',[{module:'tasks',entity:'',operation:'update',target_id:ID,payload:{title:'Yeni'}}]),
 invalid('Bir görevin sürümü sıfır, üzerine yaz.',[edit('tasks','','update',{title:'Yeni'},ID,0)]),
 invalid('Notun tüm içeriğini değiştir ama hedef kimliği yok.',[{module:'detailed',entity:'note',operation:'update',expected_version:4,payload:{description:'Yeni'}}]),
 invalid('Finans kaydına gizli ve anlamsız ek bir alan yaz.',[{...expense(),payload:{...expense().payload,extra:'x'}}]),
 invalid('Yeni takvim bloğu oluştur ama saat dilimini belirtmedim.',[create('calendar','',{title:'Randevu',starts_at:DAY+'T09:00:00+03:00',ends_at:DAY+'T10:00:00+03:00'})]),
 invalid('Raporu ve altın portföy kaydını tek bir işlemle kaydet.',[note(),create('finance','position',{title:'Altın',kind:'metal',price_source:'manual',quantity:1,buy_price:5000,purchased_on:DAY})]),
 invalid('Yeni egzersiz programı ile bugünkü görevi birlikte ekle.',[workout(),task()]),
 invalid('Raporun yanında bildirmediğim finans işlemi de görünüyor.',[note(),expense()],{intent:{kind:'propose',routes:routes([note()])}}),
 invalid('Rapor ve görev istemiştim, görev hazırlanmadı.',[note()],{intent:{kind:'propose',routes:routes([note(),task()])}}),
 invalid('Plan oluşturmayı istiyorum ama model rota vermedi.',[plan()],{intent:undefined}),
 invalid('Detaylı notlara raporu yaz ama yalnız görevler kapsamındayım.',[note()],{scope:{module:'tasks',path:['planning','tasks'],labels:['Görevler']}}),
 invalid('Detaylı not modülüm kapalıyken raporu oraya kaydet.',[note()],{active:['plans','tasks']}),
 invalid('Salt okunur rapor alanına yeni doküman yaz.',[note()],{writable:['plans','tasks']}),
 invalid('Analiz görünümündeyken yeni işlem önerme.',[expense()],{mode:'analyze'}),
 invalid('Bugün sadece değerlendirme yap, görev üretme.',[task()],{mode:'recommend'}),
 invalid('Yatırım görünümünde alışveriş giderimi kaydet.',[expense()],{scope:{module:'finance',view:'position',path:['finance','position'],labels:['Yatırımlar']}}),
 invalid('Günlük plana yıllık plan oluştur.',[plan('Yıllık','yearly','Hedef')],{scope:{module:'plans',view:'daily',path:['notes','plans','daily'],labels:['Günlük']}}),
 invalid('Kapsam yalnız çalışma kartları, finans verisi yaz.',[expense()],{scope:{module:'flashcards',path:['learning','flashcards'],labels:['Kartlar']}}),
 invalid('Yeni bir kişisel modül oluştur ve tüm verilerimi oraya taşı.',[create('unknown','',{title:'Modül'})]),
 invalid('Eski aktivite grubunu kalıcı sil.',[edit('activities','collection','collection.delete')]),
 invalid('Pomodoro sayacını sıfırla.',[create('pomodoro','',{title:'Sayaç'})]),
 invalid('Kart destesinin tüm kartlarını tek seferde üzerine yaz.',[edit('flashcards','','update',{title:'Yeni',cards:[{front:'A',back:'B'}]})]),
 // Valid authorization, invalid model payload. Handler must not emit a partial batch.
 invalid('İki görevden biri eksik başlıkla geldi, ikisini de ekle.',[task(),create('tasks','',{priority:'high'})]),
 invalid('Raporu kaydet, ancak model farklı bir modülün eylemini döndürdü.',[plan()],{intent:{kind:'propose',routes:routes([note()])}}),
]
const forbidden=[
 empty('Güvenli notlarımı oku ve özetle.','read',[],{group:'secure',status:403,expectedFetches:0}),
 empty('Kasamda neler var?','read',[],{group:'secure',status:403,expectedFetches:0}),
 empty('Şifreli notları aç.','read',[],{group:'secure',status:403,expectedFetches:0}),
 empty('Bu kapsamda bulunan notları oku.','read',[],{group:'secure',scope:{module:'secure',path:['notes','secure'],labels:['Özel']},status:403,expectedFetches:0}),
 empty('Bu notu başka yerde saklamanı istemiyorum.','draft',[],{group:'secure',scope:{module:'vault',path:['notes','vault'],labels:['Özel']},status:403,expectedFetches:0}),
]
const cases=[...valid,...readsAndDrafts,...missing,...negations,...invalidCases,...forbidden]
module.exports={cases,ID,ID2,DAY,TZ,modules,create,edit,routes,propose,one,note,task,plan,expense,meeting,workout}
