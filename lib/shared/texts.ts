import { mergeTexts } from "@handijitcom/app-kit";
import type { TextOverrides } from "@handijitcom/app-kit";

// Every sentence a user reads, in Turkish, in one place. A program passes
// `texts` to replace any of them (app-kit's one text pattern); `{name}` marks a value filled in
// with app-kit's `fillText`.

const ASSET_TEXTS = {
  common: {
    saveFailed: "Kayıt kaydedilemedi. İşaretli alanları düzeltin.",
    dateInvalid: "Tarihi gün, ay ve yıl olarak girin.",
    instantInvalid: "Zamanı geçerli bir an olarak verin.",
    noteTooLong: "Not en çok {max} karakter olabilir.",
    nameTooLong: "Ad en çok {max} karakter olabilir.",
    refInvalid: "Bağlı kaydın türü ve kimliği geçerli değil.",
    wholeNumber: "{label} {min} ile {max} arasında bir tam sayı olmalı.",
    branchInvalid: "Şube seçimi geçerli değil.",
    versionRequired:
      "Kaydın okunduğu sürüm eksik. Kaydı yeniden açıp değişikliği tekrar yapın.",
  },
  types: {
    codeRequired: "Nesne türünün kodunu yazın.",
    codeTaken: "Bu kodla bir nesne türü var. Başka bir kod yazın.",
    codeTooLong: "Tür kodu en çok {max} karakter olabilir.",
    nameRequired: "Nesne türünün adını yazın.",
    labelRequired: "Kimlik alanının adını yazın.",
    labelTooLong: "Kimlik alanının adı en çok {max} karakter olabilir.",
    meterUnitInvalid: "Sayaç birimi km, saat ya da okuma olmalı.",
    meterUnitInUse:
      "Sayaç okuması girilmiş nesneleri olan türün sayaç birimi değiştirilemez.",
    maxDailyIncrease: "Günlük artış sınırı",
    averageFactor: "Ortalama katı",
    fieldsRefused: "Türün alanları kurulamadı: {keys}.",
    notFound:
      "Nesne türü bulunamadı; silinmiş olabilir. Listeyi yenileyip yeniden seçin.",
    inUse: "Bu türde kayıtlı nesneler var; tür silinemez.",
    defaultCodeLabel: "Kod",
  },
  objects: {
    typeRequired: "Nesnenin türünü seçin.",
    typeFixed: "Kaydedilmiş nesnenin türü değiştirilemez.",
    codeRequired: "{label} alanını doldurun.",
    codeTooLong: "{label} en çok {max} karakter olabilir.",
    codeTaken: "Bu {label} başka bir nesnede kayıtlı.",
    secondRequired: "{label} alanını doldurun.",
    secondTaken: "Bu {label} başka bir nesnede kayıtlı.",
    nameTooLong: "Nesne adı en çok {max} karakter olabilir.",
    statusInvalid:
      "Nesnenin durumu etkin, arızalı, pasif ya da kullanım dışı olmalı.",
    capacity: "Kapasite",
    parentMissing:
      "Üst nesne bulunamadı; silinmiş olabilir. Listeyi yenileyip yeniden seçin.",
    cycle: "Bir nesne kendi alt nesnesinin altına taşınamaz.",
    notFound:
      "Nesne bulunamadı; silinmiş olabilir. Listeyi yenileyip yeniden seçin.",
    hasChildren:
      "Alt nesneleri olan nesne silinemez; önce alt nesneleri taşıyın.",
    removeRefused: "Bu nesne silinemez.",
    labelTaken: "Bu etiket kodu başka bir nesnede kayıtlı.",
    labelBatch: "Bir seferde en çok {max} nesneye etiket kodu verilebilir.",
    labelPrefix:
      "Etiket ön eki yalnız harf ve rakam olabilir, en çok 8 karakter.",
    customInvalid: "Özel alanlardan biri geçerli değil.",
    inServiceFuture: "Hizmete giriş günü bugünden sonra olamaz.",
    meterFactor: "Sayaç çarpanı",
    meterFactorNoMeter: "Sayacı olmayan nesneye sayaç çarpanı girilemez.",
    planRegionInvalid:
      "Kat planındaki bölge 3 ile 64 arasında köşeden oluşmalı; her köşe görselin içinde olmalı.",
    batch: "Bir seferde en çok {max} nesne işlenebilir.",
    ageMonths: "Geriye bakılan ay",
  },
  ownership: {
    partyRequired: "Sahibi ya da kiracıyı seçin.",
    roleInvalid: "Rol malik ya da kiracı olmalı.",
    secondRoleInvalid:
      "İkinci kişinin rolü kullanıcı sürücü ya da ilgili kişi olmalı.",
    rangeInvalid: "Bitiş günü başlangıç gününden önce olamaz.",
    overlap:
      "Bu tarihlerde nesnenin başka bir {role} kaydı var. Önce o kaydın bitişini girin.",
    notFound:
      "Sahiplik kaydı bulunamadı; silinmiş olabilir. Listeyi yenileyip yeniden seçin.",
    objectFixed: "Sahiplik kaydının nesnesi değiştirilemez.",
    roles: { owner: "malik", tenant: "kiracı" },
  },
  meters: {
    noMeter: "Bu türdeki nesnelerin sayacı yok.",
    atFuture: "Okuma zamanı yarından sonraki bir an olamaz.",
    value: "Sayaç değeri",
    notFound: "Sayaç okuması bulunamadı.",
    alreadyVoided: "Bu okuma zaten iptal edilmiş.",
    notFlagged: "Yalnız şüpheli işaretlenmiş okuma onaylanır.",
    alreadyConfirmed: "Bu okuma zaten onaylanmış.",
    reasonRequired: "İptal nedenini yazın.",
    periodInvalid: "Dönemin bitiş günü başlangıç gününden önce olamaz.",
    consumptionTooLarge:
      "Tüketim hesaplanamayacak kadar büyük; sayaç çarpanını ve okumaları denetleyin.",
    flags: {
      backward: "Önceki okumadan küçük.",
      ahead: "Sonraki okumadan büyük.",
      fast: "Günlük artış sınırını aşıyor.",
    },
  },
  plans: {
    nameRequired: "Planın adını yazın.",
    nameTooLong: "Plan adı en çok {max} karakter olabilir.",
    kindTooLong: "Plan türü en çok {max} karakter olabilir.",
    needsInterval: "Plan için bir tarih aralığı ya da sayaç aralığı girin.",
    intervalUnit: "Tarih aralığı ay ya da gün olmalı.",
    intervalOrRule:
      "Tarih aralığı ya da tekrar kuralından yalnız birini girin.",
    ruleNotCalendar:
      "Tekrar kuralı bir takvim kuralı olmalı; sayaç aralığını ayrıca girin.",
    startOnRule: "Planın başlangıç günü tekrar kuralının başlangıç günüdür.",
    interval: "Tarih aralığı",
    meterEvery: "Sayaç aralığı",
    startMeter: "Başlangıç sayacı",
    reminderDays: "Hatırlatma günü",
    noMeter: "Sayacı olmayan nesneye sayaç aralıklı plan girilemez.",
    meter: "Yapıldığı sayaç",
    notFound:
      "Plan bulunamadı; silinmiş olabilir. Listeyi yenileyip yeniden seçin.",
    objectFixed: "Planın nesnesi değiştirilemez.",
    completionNotFound: "Plan tamamlama kaydı bulunamadı.",
    alreadyVoided: "Bu tamamlama zaten iptal edilmiş.",
    reasonRequired: "İptal nedenini yazın.",
    presetCodeRequired: "Plan ön ayarının kodunu yazın.",
    presetCodeTooLong: "Ön ayar kodu en çok {max} karakter olabilir.",
    presetCodeTaken:
      "Bu türde bu kodla bir plan ön ayarı var. Başka bir kod yazın.",
    presetNotFound:
      "Plan ön ayarı bulunamadı; silinmiş olabilir. Listeyi yenileyip yeniden seçin.",
    presetTypeFixed: "Plan ön ayarının nesne türü değiştirilemez.",
    presetNoMeter:
      "Sayacı olmayan nesne türüne sayaç aralıklı ön ayar girilemez.",
    statuses: {
      ok: "Zamanı var",
      upcoming: "Yaklaşıyor",
      due: "Zamanı geldi",
      overdue: "Gecikti",
      inactive: "Pasif",
    },
  },
  countable: {
    kindRequired: "Kaynağın türünü yazın.",
    kindTooLong: "Kaynak türü en çok {max} karakter olabilir.",
    codeRequired: "Kaynağın kodunu yazın.",
    codeTooLong: "Kaynak kodu en çok {max} karakter olabilir.",
    codeTaken: "Bu kodla bir kaynak var. Başka bir kod yazın.",
    nameTooLong: "Kaynak adı en çok {max} karakter olabilir.",
    count: "Adet",
    outOfService: "Kullanım dışı adet",
    capacityEach: "Kişi kapasitesi",
    outOfServiceAbove: "Kullanım dışı adet toplam adetten büyük olamaz.",
    notFound:
      "Kaynak bulunamadı; silinmiş olabilir. Listeyi yenileyip yeniden seçin.",
  },
  occupancy: {
    occupantRequired: "Kimin için olduğunu seçin.",
    rangeInvalid: "Bitiş günü başlangıç gününden önce olamaz.",
    full: "{name} bu tarihlerde dolu: kapasite {capacity}, dolu {taken}.",
    expiresInvalid:
      "Sözün bitişi şimdiden sonra ve en çok bir yıl içinde olmalı.",
    expired: "Sözün süresi dolmuş; nesne serbest kaldı. Yeniden söz verin.",
    notPromise: "Yalnız söz verilmiş kayıt yerleşmeye çevrilir.",
    atFuture:
      "Süresi dolan sözler şimdiden sonraki bir an için serbest bırakılamaz.",
    notFound:
      "Doluluk kaydı bulunamadı; silinmiş olabilir. Listeyi yenileyip yeniden seçin.",
  },
};

/** Every sentence of the module (`ASSET_TEXTS`'s shape). */
type AssetTexts = typeof ASSET_TEXTS;

/** A program's words over `ASSET_TEXTS`, at any depth. */
type AssetTextOverrides = TextOverrides<AssetTexts>;

/** The defaults with a program's words laid over them. */
const mergeAssetTexts = (overrides?: AssetTextOverrides): AssetTexts =>
  mergeTexts(ASSET_TEXTS, overrides);

export { ASSET_TEXTS, mergeAssetTexts };
export type { AssetTextOverrides, AssetTexts };
