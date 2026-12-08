import type { Category } from '../../domain/types';

/**
 * Bobot menentukan pemenang saat beberapa kata cocok:
 *   3 = niat eksplisit ("jajan bakso" adalah jajan)
 *   2 = barang/jasa spesifik ("pulsa di indomaret" adalah pulsa)
 *   1 = nama toko/layanan atau kata umum
 * Bobot sama: frasa terpanjang menang. Pencocokan selalu per kata utuh.
 */
export interface DictionaryEntry {
  phrase: string;
  category: Category;
  weight: 1 | 2 | 3;
}

/** "top up X" dan "topup X": penulisan dengan/tanpa spasi dianggap sama. */
const topup_variants = (names: string): string => names.split('|').flatMap((n) => [`top up ${n}`, `topup ${n}`]).join('|');

const entries = (category: Category, weight: DictionaryEntry['weight'], phrases: string): DictionaryEntry[] =>
  phrases.split('|').map((phrase) => ({ phrase, category, weight }));

export const DICTIONARY: readonly DictionaryEntry[] = [
  ...entries('jajan_kopi', 3, 'jajan|ngopi|nongkrong'),

  ...entries('makanan_pokok', 2, 'makan|makanan|makan siang|makan malam|sarapan|nasi|nasi goreng|nasi padang|warteg|warung makan|lauk|sayur|beras|telur|telor|minyak goreng|indomie|mie ayam|mi ayam|bakso|baso|soto|sate|ayam|ayam geprek|geprek|pecel|gado-gado|ketoprak|bubur|galon|air galon|air mineral|air putih|gas|elpiji|lpg|gofood|go food|grabfood|grab food|shopeefood'),
  ...entries('jajan_kopi', 2, 'kopi|kopi kenangan|janji jiwa|starbucks|boba|chatime|mixue|cemilan|camilan|snack|es teh|es kopi|es krim|martabak|gorengan|seblak|cilok|cireng|roti|donat|air kelapa'),
  ...entries('transportasi', 2, 'bensin|pertalite|pertamax|solar|parkir|tol|ojol|ojek|goride|gocar|grabbike|grabcar|maxim|angkot|angkutan|krl|mrt|lrt|transjakarta|busway|kereta|tiket kereta|tiket bus|travel|servis motor|service motor|servis mobil|ganti oli|oli|tambal ban|ban|bengkel|cuci motor|cuci mobil|e-toll|etoll|flazz|brizzi|tapcash|jakcard|e-money|emoney|e money|' + topup_variants('etoll|e-toll|e toll|flazz|e-money|emoney|e money|brizzi|tapcash|jakcard')),
  ...entries('tagihan_wajib', 2, 'kos|kost|kosan|kontrakan|sewa kamar|listrik|token listrik|pln|pdam|bayar air|tagihan air|wifi|indihome|internet|pulsa|kuota|paket data|top up pulsa|cicilan|angsuran|bpjs|asuransi|pajak|iuran|spp|ukt|zakat'),
  ...entries('belanja_lifestyle', 2, 'baju|kaos|celana|sepatu|sandal|tas|jaket|skincare|kosmetik|parfum|sabun|sampo|shampoo|odol|deterjen|hape|hp|casing|charger|headset|earphone|buku|komik|game|steam|top up game|top up diamond|diamond|nonton|bioskop|netflix|spotify|konser|rokok'),
  ...entries('lainnya', 2, 'laundry|londri|potong rambut|cukur|obat|apotek|dokter|sedekah|sumbangan|donasi|kondangan|kado'),

  ...entries('makanan_pokok', 1, 'padang'),
  ...entries('jajan_kopi', 1, 'es'),
  ...entries('transportasi', 1, 'gojek|grab'),
  ...entries('tagihan_wajib', 1, 'air'),
  ...entries('belanja_lifestyle', 1, 'indomaret|alfamart|alfamidi|shopee|tokopedia|lazada|tiktok shop'),
  // Top up e-wallet yang disebut namanya: saldo dompet digital bukan konsumsi tertentu, jadi 'lainnya' dan tidak ragu.
  // Bobot 2 mengalahkan 'top up' polos (bobot 1) dan toko/layanan bobot 1 seperti 'gojek'/'shopee'.
  ...entries('lainnya', 2, topup_variants('gopay|go-pay|ovo|dana|shopeepay|shopee pay|linkaja|link aja|isaku|sakuku|gopay later|jenius|doku|paypal|e-wallet|ewallet|dompet digital')),
  // 'top up' polos tanpa nama layanan: biarkan user yang memastikan.
  ...entries('lainnya', 1, 'top up|topup'),
];

/** Cocok dengan frasa ini saja belum cukup yakin. */
export const UNSURE_PHRASES: ReadonlySet<string> = new Set(['top up', 'topup']);
