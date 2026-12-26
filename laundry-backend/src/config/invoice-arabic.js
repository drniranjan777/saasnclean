/** The printed invoice's own words in Arabic. The names of garments and people, and of services the owner added, print as they were saved. */
const ARABIC_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

const ARABIC_WORDS = {
  'Paper:': 'الورق:', 'Print / Save as PDF': 'طباعة / حفظ PDF', 'Download invoice (PDF)': 'تنزيل الفاتورة (PDF)', kg: 'كجم', Share: 'مشاركة', 'Link copied': 'تم نسخ الرابط',
  'Tax Invoice': 'فاتورة ضريبية', Invoice: 'فاتورة', CANCELLED: 'ملغاة', rev: 'مراجعة',
  VAT: 'ضريبة القيمة المضافة', 'VAT included': 'شاملة ضريبة القيمة المضافة', TRN: 'رقم التسجيل الضريبي (TRN)',
  GST: 'الضريبة', 'GST included': 'شاملة الضريبة', GSTIN: 'الرقم الضريبي', SAC: 'رمز الخدمة',
  'Invoice no.': 'رقم الفاتورة', 'Invoice date': 'تاريخ الفاتورة', 'Order no.': 'رقم الطلب', 'Order source': 'مصدر الطلب', Payment: 'الدفع',
  Date: 'التاريخ', Order: 'الطلب', Source: 'المصدر', Customer: 'العميل', Phone: 'الهاتف', 'Ph:': 'هاتف:', Delivery: 'التسليم',
  to: 'إلى', 'Tag:': 'رقم القطعة:', 'Tags:': 'أرقام القطع:', 'Price details': 'تفاصيل السعر', 'Scan to pay': 'امسح الرمز للدفع', 'Payment method': 'طريقة الدفع',
  'Bill to': 'فاتورة إلى', 'Pickup date': 'تاريخ الاستلام', 'Expected delivery': 'التسليم المتوقع', 'Place of supply': 'مكان التوريد',
  Description: 'الوصف', Item: 'القطعة', Qty: 'الكمية', Rate: 'السعر', 'Disc.': 'الخصم', Amount: 'المبلغ', Amt: 'المبلغ',
  Laundry: 'غسيل وكي', 'Dry Cleaning': 'تنظيف جاف', 'Steam Ironing': 'كي بالبخار', Washing: 'غسيل', Ironing: 'كي', 'Wash & Iron': 'غسيل وكي', 'Wash & Fold': 'غسيل وطي',
  'Abu Dhabi': 'أبوظبي', Dubai: 'دبي', Sharjah: 'الشارقة', Ajman: 'عجمان', 'Umm Al Quwain': 'أم القيوين', 'Ras Al Khaimah': 'رأس الخيمة', Fujairah: 'الفجيرة',
  'Total garments': 'إجمالي القطع', Subtotal: 'المجموع الفرعي', Discount: 'الخصم', 'Pickup & delivery': 'الاستلام والتوصيل',
  'Taxable amount': 'المبلغ الخاضع للضريبة', 'Round-off': 'التقريب', 'Grand total': 'الإجمالي',
  'Amount paid': 'المبلغ المدفوع', 'Balance due': 'المبلغ المتبقي', 'Credit due to customer': 'رصيد مستحق للعميل',
  Unpaid: 'غير مدفوعة', 'Partially paid': 'مدفوعة جزئياً', Paid: 'مدفوعة', 'Paid (credit due)': 'مدفوعة (رصيد مستحق)', Refunded: 'تم رد المبلغ',
  'Payment history': 'سجل الدفعات', Refund: 'رد مبلغ', 'Payment method:': 'طريقة الدفع:',
  CASH: 'نقداً', CARD: 'بطاقة', ONLINE: 'عبر الإنترنت', WALLET: 'المحفظة', cash: 'نقداً', card: 'بطاقة', online: 'عبر الإنترنت', wallet: 'المحفظة',
  cod: 'الدفع عند الاستلام', Cash: 'نقداً', Card: 'بطاقة', Online: 'عبر الإنترنت', Wallet: 'المحفظة',
  'Customer app': 'تطبيق العميل', 'Scheduled pickup': 'استلام مجدول', 'Store counter': 'المتجر', 'Pickup partner': 'مندوب الاستلام', 'Admin panel': 'لوحة الإدارة',
  'Walk-in customer': 'عميل مباشر', 'Terms &amp; conditions': 'الشروط والأحكام', Instructions: 'التعليمات', 'Authorised signatory': 'المفوض بالتوقيع',
  'This is a computer-generated invoice.': 'هذه فاتورة صادرة آلياً.',
  'Garments are processed at the owner\'s risk. Colour fastness and shrinkage are not guaranteed. Claims must be made within 24 hours of delivery.':
    'تتم معالجة الملابس على مسؤولية صاحبها. لا نضمن ثبات اللون أو عدم الانكماش. تُقدَّم المطالبات خلال 24 ساعة من التسليم.',
};

module.exports = { ARABIC_WORDS, ARABIC_MONTHS };
