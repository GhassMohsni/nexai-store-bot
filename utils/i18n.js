'use strict';

// ─── Translations for 4 languages ─────────────────────────────────────
// en = English, ar = Arabic, vi = Vietnamese, es = Spanish

const translations = {
  en: {
    // Language picker
    pick_language: '🌐 <b>Welcome!</b>\n\nPlease choose your language:',
    language_set: '✅ Language set to English',
    lang_english: '🇬🇧 English',
    lang_arabic: '🇸🇦 العربية',
    lang_vietnamese: '🇻🇳 Tiếng Việt',
    lang_spanish: '🇪🇸 Español',

    // Main menu
    main_menu_title: '🏠 <b>Main Menu</b>',
    btn_products: '🛍 Products',
    btn_preorders: '🔜 Pre-Orders',
    btn_wallet: '💰 Wallet',
    btn_orders: '📦 My Orders',
    btn_support: '💬 Support',
    btn_referral: '👥 Referral',
    btn_language: '🌐 Language',

    // Common buttons
    btn_back: '🔙 Back',
    btn_cancel: '❌ Cancel',
    btn_confirm: '✅ Confirm',
    btn_yes: '✅ Yes',
    btn_no: '❌ No',

    // Products
    products_title: '🛍 <b>Our Products</b>',
    no_products: 'No products available at the moment.',
    out_of_stock: '❌ Out of Stock',
    buy_now: '🛒 Buy Now',
    notify_back: '🔔 Notify me when back in stock',
    you_will_be_notified: '✅ You will be notified when this product is back in stock.',

    // Pre-orders
    preorder_title: '🔜 <b>Pre-Order Products</b>',
    preorder_intro: 'Reserve your spot — pay now, receive when stock arrives.',
    no_preorders: 'No pre-order products available at the moment.',
    preorder_reserve: '🔜 Reserve Pre-Order',
    preorder_full: '❌ All slots reserved',
    preorder_enter_qty: 'Enter the quantity you want to reserve',
    preorder_enter_email: '📧 Please enter your email for delivery:',
    preorder_confirm: '🔜 <b>Confirm Pre-Order</b>',
    preorder_confirmed: '✅ <b>Pre-Order Confirmed!</b>',
    preorder_cancelled: '❌ Pre-order cancelled.',

    // Buy flow
    buy_enter_qty: '🔢 Enter quantity:',
    buy_enter_email: '📧 Enter your email for delivery:',
    buy_invalid_qty: '❌ Please enter a valid number.',
    buy_invalid_email: '❌ Please enter a valid email.',
    order_summary: '🧾 <b>Order Summary</b>',
    insufficient_balance: '❌ <b>Insufficient balance!</b>',

    // Wallet
    wallet_title: '💰 <b>Your Wallet</b>',
    wallet_balance: 'Balance',
    wallet_topup: '💳 Top Up Wallet',
    wallet_transactions: '📜 Transactions',

    // Orders
    orders_title: '📦 <b>My Orders</b>',
    no_orders: 'You have no orders yet.',

    // Support
    support_title: '💬 <b>Support</b>',
    support_send_msg: '📝 Send Message',

    // Referral
    referral_title: '👥 <b>Referral Program</b>',
    referral_link: 'Your link',
    referral_total: 'Total Referrals',
    referral_earned: 'Total Earned',

    // Errors
    error_generic: '❌ Something went wrong. Please try again.',
    error_session_expired: '❌ Session expired. Please try again.',

    // Payment Confirmed
    payment_confirmed: '✅ <b>Payment Confirmed!</b>',
    purchase_date: 'Purchase Date',
    your_products: '🎁 <b>Your Product(s):</b>',
    thank_you: '✨ Thank you! Use /start → My Orders to re-view anytime.',
  },

  ar: {
    pick_language: '🌐 <b>أهلاً وسهلاً!</b>\n\nاختر اللغة المفضلة:',
    language_set: '✅ تم تعيين اللغة إلى العربية',
    lang_english: '🇬🇧 English',
    lang_arabic: '🇸🇦 العربية',
    lang_vietnamese: '🇻🇳 Tiếng Việt',
    lang_spanish: '🇪🇸 Español',

    main_menu_title: '🏠 <b>القائمة الرئيسية</b>',
    btn_products: '🛍 المنتجات',
    btn_preorders: '🔜 الحجوزات المسبقة',
    btn_wallet: '💰 المحفظة',
    btn_orders: '📦 طلباتي',
    btn_support: '💬 الدعم',
    btn_referral: '👥 الإحالة',
    btn_language: '🌐 اللغة',

    btn_back: '🔙 رجوع',
    btn_cancel: '❌ إلغاء',
    btn_confirm: '✅ تأكيد',
    btn_yes: '✅ نعم',
    btn_no: '❌ لا',

    products_title: '🛍 <b>منتجاتنا</b>',
    no_products: 'لا توجد منتجات متاحة حالياً.',
    out_of_stock: '❌ نفد المخزون',
    buy_now: '🛒 اشترِ الآن',
    notify_back: '🔔 أبلغني عند توفره',
    you_will_be_notified: '✅ سيتم إبلاغك عند توفر المنتج.',

    preorder_title: '🔜 <b>الحجوزات المسبقة</b>',
    preorder_intro: 'احجز مكانك — ادفع الآن، استلم عند وصول المخزون.',
    no_preorders: 'لا توجد منتجات للحجز المسبق حالياً.',
    preorder_reserve: '🔜 احجز الآن',
    preorder_full: '❌ نفدت كل الأماكن',
    preorder_enter_qty: 'أدخل الكمية التي تريد حجزها',
    preorder_enter_email: '📧 الرجاء إدخال البريد الإلكتروني للتسليم:',
    preorder_confirm: '🔜 <b>تأكيد الحجز</b>',
    preorder_confirmed: '✅ <b>تم تأكيد الحجز!</b>',
    preorder_cancelled: '❌ تم إلغاء الحجز.',

    buy_enter_qty: '🔢 أدخل الكمية:',
    buy_enter_email: '📧 أدخل البريد الإلكتروني للتسليم:',
    buy_invalid_qty: '❌ الرجاء إدخال رقم صحيح.',
    buy_invalid_email: '❌ الرجاء إدخال بريد إلكتروني صحيح.',
    order_summary: '🧾 <b>ملخص الطلب</b>',
    insufficient_balance: '❌ <b>الرصيد غير كافٍ!</b>',

    wallet_title: '💰 <b>محفظتك</b>',
    wallet_balance: 'الرصيد',
    wallet_topup: '💳 شحن المحفظة',
    wallet_transactions: '📜 المعاملات',

    orders_title: '📦 <b>طلباتي</b>',
    no_orders: 'ليس لديك أي طلبات بعد.',

    support_title: '💬 <b>الدعم</b>',
    support_send_msg: '📝 إرسال رسالة',

    referral_title: '👥 <b>برنامج الإحالة</b>',
    referral_link: 'رابطك',
    referral_total: 'إجمالي الإحالات',
    referral_earned: 'إجمالي الأرباح',

    error_generic: '❌ حدث خطأ ما. الرجاء المحاولة مرة أخرى.',
    error_session_expired: '❌ انتهت الجلسة. الرجاء المحاولة مرة أخرى.',

    payment_confirmed: '✅ <b>تم تأكيد الدفع!</b>',
    purchase_date: 'تاريخ الشراء',
    your_products: '🎁 <b>منتجاتك:</b>',
    thank_you: '✨ شكراً لك! استخدم /start ← طلباتي لمراجعتها لاحقاً.',
  },

  vi: {
    pick_language: '🌐 <b>Chào mừng!</b>\n\nVui lòng chọn ngôn ngữ:',
    language_set: '✅ Đã đặt ngôn ngữ thành Tiếng Việt',
    lang_english: '🇬🇧 English',
    lang_arabic: '🇸🇦 العربية',
    lang_vietnamese: '🇻🇳 Tiếng Việt',
    lang_spanish: '🇪🇸 Español',

    main_menu_title: '🏠 <b>Menu Chính</b>',
    btn_products: '🛍 Sản phẩm',
    btn_preorders: '🔜 Đặt trước',
    btn_wallet: '💰 Ví',
    btn_orders: '📦 Đơn của tôi',
    btn_support: '💬 Hỗ trợ',
    btn_referral: '👥 Giới thiệu',
    btn_language: '🌐 Ngôn ngữ',

    btn_back: '🔙 Quay lại',
    btn_cancel: '❌ Hủy',
    btn_confirm: '✅ Xác nhận',
    btn_yes: '✅ Có',
    btn_no: '❌ Không',

    products_title: '🛍 <b>Sản phẩm</b>',
    no_products: 'Hiện không có sản phẩm nào.',
    out_of_stock: '❌ Hết hàng',
    buy_now: '🛒 Mua ngay',
    notify_back: '🔔 Thông báo khi có hàng',
    you_will_be_notified: '✅ Bạn sẽ được thông báo khi sản phẩm có hàng trở lại.',

    preorder_title: '🔜 <b>Đặt trước</b>',
    preorder_intro: 'Đặt chỗ trước — thanh toán ngay, nhận khi có hàng.',
    no_preorders: 'Hiện không có sản phẩm đặt trước.',
    preorder_reserve: '🔜 Đặt trước ngay',
    preorder_full: '❌ Đã hết chỗ',
    preorder_enter_qty: 'Nhập số lượng bạn muốn đặt',
    preorder_enter_email: '📧 Vui lòng nhập email để giao hàng:',
    preorder_confirm: '🔜 <b>Xác nhận đặt trước</b>',
    preorder_confirmed: '✅ <b>Đã xác nhận đặt trước!</b>',
    preorder_cancelled: '❌ Đặt trước đã hủy.',

    buy_enter_qty: '🔢 Nhập số lượng:',
    buy_enter_email: '📧 Nhập email để giao hàng:',
    buy_invalid_qty: '❌ Vui lòng nhập một số hợp lệ.',
    buy_invalid_email: '❌ Vui lòng nhập email hợp lệ.',
    order_summary: '🧾 <b>Tóm tắt đơn hàng</b>',
    insufficient_balance: '❌ <b>Số dư không đủ!</b>',

    wallet_title: '💰 <b>Ví của bạn</b>',
    wallet_balance: 'Số dư',
    wallet_topup: '💳 Nạp tiền',
    wallet_transactions: '📜 Giao dịch',

    orders_title: '📦 <b>Đơn của tôi</b>',
    no_orders: 'Bạn chưa có đơn hàng nào.',

    support_title: '💬 <b>Hỗ trợ</b>',
    support_send_msg: '📝 Gửi tin nhắn',

    referral_title: '👥 <b>Chương trình giới thiệu</b>',
    referral_link: 'Liên kết của bạn',
    referral_total: 'Tổng giới thiệu',
    referral_earned: 'Tổng kiếm được',

    error_generic: '❌ Đã xảy ra lỗi. Vui lòng thử lại.',
    error_session_expired: '❌ Phiên đã hết hạn. Vui lòng thử lại.',

    payment_confirmed: '✅ <b>Thanh toán đã xác nhận!</b>',
    purchase_date: 'Ngày mua',
    your_products: '🎁 <b>Sản phẩm của bạn:</b>',
    thank_you: '✨ Cảm ơn bạn! Dùng /start → Đơn của tôi để xem lại.',
  },

  es: {
    pick_language: '🌐 <b>¡Bienvenido!</b>\n\nElige tu idioma:',
    language_set: '✅ Idioma establecido a Español',
    lang_english: '🇬🇧 English',
    lang_arabic: '🇸🇦 العربية',
    lang_vietnamese: '🇻🇳 Tiếng Việt',
    lang_spanish: '🇪🇸 Español',

    main_menu_title: '🏠 <b>Menú Principal</b>',
    btn_products: '🛍 Productos',
    btn_preorders: '🔜 Pre-Pedidos',
    btn_wallet: '💰 Cartera',
    btn_orders: '📦 Mis Pedidos',
    btn_support: '💬 Soporte',
    btn_referral: '👥 Referidos',
    btn_language: '🌐 Idioma',

    btn_back: '🔙 Atrás',
    btn_cancel: '❌ Cancelar',
    btn_confirm: '✅ Confirmar',
    btn_yes: '✅ Sí',
    btn_no: '❌ No',

    products_title: '🛍 <b>Nuestros Productos</b>',
    no_products: 'No hay productos disponibles en este momento.',
    out_of_stock: '❌ Sin Stock',
    buy_now: '🛒 Comprar Ahora',
    notify_back: '🔔 Avísame cuando vuelva',
    you_will_be_notified: '✅ Te avisaremos cuando esté disponible.',

    preorder_title: '🔜 <b>Pre-Pedidos</b>',
    preorder_intro: 'Reserva tu lugar — paga ahora, recibe cuando llegue.',
    no_preorders: 'No hay pre-pedidos disponibles.',
    preorder_reserve: '🔜 Reservar Pre-Pedido',
    preorder_full: '❌ Todos los lugares reservados',
    preorder_enter_qty: 'Ingresa la cantidad que quieres reservar',
    preorder_enter_email: '📧 Por favor ingresa tu email:',
    preorder_confirm: '🔜 <b>Confirmar Pre-Pedido</b>',
    preorder_confirmed: '✅ <b>¡Pre-Pedido Confirmado!</b>',
    preorder_cancelled: '❌ Pre-pedido cancelado.',

    buy_enter_qty: '🔢 Ingresa la cantidad:',
    buy_enter_email: '📧 Ingresa tu email para entrega:',
    buy_invalid_qty: '❌ Por favor ingresa un número válido.',
    buy_invalid_email: '❌ Por favor ingresa un email válido.',
    order_summary: '🧾 <b>Resumen del Pedido</b>',
    insufficient_balance: '❌ <b>¡Saldo insuficiente!</b>',

    wallet_title: '💰 <b>Tu Cartera</b>',
    wallet_balance: 'Saldo',
    wallet_topup: '💳 Recargar',
    wallet_transactions: '📜 Transacciones',

    orders_title: '📦 <b>Mis Pedidos</b>',
    no_orders: 'No tienes pedidos todavía.',

    support_title: '💬 <b>Soporte</b>',
    support_send_msg: '📝 Enviar mensaje',

    referral_title: '👥 <b>Programa de Referidos</b>',
    referral_link: 'Tu enlace',
    referral_total: 'Total Referidos',
    referral_earned: 'Total Ganado',

    error_generic: '❌ Algo salió mal. Por favor intenta de nuevo.',
    error_session_expired: '❌ Sesión expirada. Por favor intenta de nuevo.',

    payment_confirmed: '✅ <b>¡Pago Confirmado!</b>',
    purchase_date: 'Fecha de compra',
    your_products: '🎁 <b>Tus Productos:</b>',
    thank_you: '✨ ¡Gracias! Usa /start → Mis Pedidos para revisarlos.',
  },
};

// Get translated string, fallback to English, fallback to key
function t(lang, key, vars = {}) {
  const safeLang = translations[lang] ? lang : 'en';
  let s = translations[safeLang][key] || translations.en[key] || key;
  // Variable replacement: {name} → value
  for (const [k, v] of Object.entries(vars)) {
    s = s.replace(new RegExp(`\\{${k}\\}`, 'g'), v);
  }
  return s;
}

const SUPPORTED_LANGS = ['en', 'ar', 'vi', 'es'];

module.exports = { t, translations, SUPPORTED_LANGS };
