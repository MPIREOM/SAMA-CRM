import type { Guide } from "./types";

export const questions: Guide = {
  image: "/images/hotel/pool-wide.jpg",
  actions: ["book", "whatsapp"],
  text: {
    en: {
      metaTitle: "Questions about Sama Hotel, Jabal Al Akhdar",
      metaDescription:
        "Breakfast, the heated pool, check-in times, children, payment and cancellation at Sama Hotel in Jabal Al Akhdar, Oman.",
      title: "Questions about Sama Hotel",
      intro:
        "Sama Hotel is a mountain hotel in Saih Qatanah, Jabal Al Akhdar, at 2,000 metres and about two hours from Muscat. You book online with no deposit and pay when you arrive.",
      body: `
# Booking and paying
## Do I pay when I book?
No. You pay at the hotel when you arrive, by cash or card. We never ask for card details online.
## What does the price include?
The room and free Wi-Fi. Room prices are shown before taxes and fees, and you see the full total before you confirm. Meals are extra.
## Which taxes and fees are added?
- **Service charge:** {service}%
- **Tourism fee:** {tourism}%
- **Municipality fee:** {municipality}%
- **VAT:** {vat}%, on the total with the fees
## Can I cancel for free?
Yes, up to {cancelHours} hours before check-in. After that, or if you don't arrive, we charge the first night. Group bookings follow the terms on their confirmation.
# Your stay
## What time are check-in and check-out?
Check-in is from {checkIn} and check-out is by {checkOut}. To arrive earlier or leave later, message us on the day and we will help if a room is free.
## Is breakfast included?
No, but you can add it when you book or once you are here. Meals are priced per room, per night, before taxes and fees:
- **Breakfast:** {breakfastPrice}, {breakfastTime}
- **Lunch:** {lunchPrice}, {lunchTime}
- **Dinner:** {dinnerPrice}, {dinnerTime}
## Is the pool heated?
Yes, in winter. The pool is outdoors on the cliff edge and open all the time, with a shallow pool for children beside it.
## Do the rooms have heating?
Yes. Every room has heating, air-conditioning and a balcony.
## Which rooms have a view of the canyon?
The mountain-view Deluxe Rooms and Sama Suites, which also face the sunset. City-view rooms face Saih Qatanah and the sunrise. Chalets are on the ground floor, with their own garden beside the pool. [See all rooms](/rooms).
## Can I add an extra bed?
Yes, up to {bedMax} in each room, for {bedPrice} per bed, per night, before taxes and fees.
Children under {childAge} stay free in the beds already there, and a baby's cot is free.
## Can I smoke at the hotel?
Only on the balconies, never inside the rooms.
## Can I bring a pet?
No, pets are not allowed.
# Getting here and around
## Do I need a 4WD?
Yes, or an electric car, to pass the police checkpoint at Birkat Al Mouz.
Without either, park there and book our 4WD for {transferPrice} per car each way, before taxes and fees.
See [Getting here](/getting-here).
## Is there parking?
Yes, parking at the hotel is free.
## Can I visit The Peak without staying?
Yes. [Our coffee shop](/the-peak) is open to everyone, every day from 07:00 to 22:00.
## Do you take groups and company events?
Yes. Our hall seats 150 people, with or without rooms. Ask for a quotation on the [Groups page](/groups).
## How do I reach you?
WhatsApp is quickest: {whatsapp}. You can also call {phone} or write to {email}, at any hour.
`,
    },
    ar: {
      metaTitle: "أسئلة عن فندق سما في الجبل الأخضر",
      metaDescription:
        "الإفطار والمسبح المدفأ ومواعيد الوصول والأطفال والدفع والإلغاء في فندق سما بالجبل الأخضر.",
      title: "أسئلة عن فندق سما",
      intro:
        "فندق سما فندق جبلي في سيح قطنة بالجبل الأخضر، على ارتفاع 2000 متر وعلى بُعد نحو ساعتين من مسقط. تحجزون عبر الإنترنت من دون عربون، وتدفعون عند وصولكم.",
      body: `
# الحجز والدفع
## هل أدفع عند الحجز؟
لا. تدفعون في الفندق عند الوصول، نقداً أو بالبطاقة. ولا نطلب بيانات البطاقة عبر الإنترنت أبداً.
## ماذا يشمل السعر؟
الغرفة وواي فاي مجاني. تُعرض أسعار الغرف قبل الضرائب والرسوم، ويظهر لكم الإجمالي كاملاً قبل تأكيد الحجز. أما الوجبات فبسعر إضافي.
## ما الضرائب والرسوم المضافة؟
- **رسوم الخدمة:** {service}%
- **رسوم السياحة:** {tourism}%
- **رسوم البلدية:** {municipality}%
- **ضريبة القيمة المضافة:** {vat}% على المجموع مع الرسوم
## هل يمكنني الإلغاء مجاناً؟
نعم، حتى {cancelHours} ساعة قبل موعد تسجيل الوصول. بعد ذلك، أو في حال عدم الحضور، نحتسب قيمة الليلة الأولى. وتخضع حجوزات المجموعات للشروط الواردة في تأكيد الحجز.
# إقامتكم
## ما موعد تسجيل الوصول والمغادرة؟
تسجيل الوصول من {checkIn} والمغادرة حتى {checkOut}. للوصول المبكر أو المغادرة المتأخرة، راسلونا في اليوم نفسه وسنساعدكم إن توفرت غرفة.
## هل الإفطار مشمول؟
لا، لكن يمكنكم إضافته عند الحجز أو بعد وصولكم. وأسعار الوجبات للغرفة في الليلة، قبل الضرائب والرسوم:
- **الإفطار:** {breakfastPrice}، {breakfastTime}
- **الغداء:** {lunchPrice}، {lunchTime}
- **العشاء:** {dinnerPrice}، {dinnerTime}
## هل المسبح مدفأ؟
نعم، في الشتاء. المسبح خارجي على حافة الجبل ومفتوح في كل الأوقات، وبجانبه مسبح ضحل للأطفال.
## هل في الغرف تدفئة؟
نعم. في كل غرفة تدفئة وتكييف وشرفة.
## أي الغرف تطل على الوادي؟
غرف ديلوكس وأجنحة سما ذات إطلالة الجبل، وهي تطل أيضاً على الغروب. أما الغرف ذات إطلالة المدينة فتطل على سيح قطنة والشروق. والشاليهات في الطابق الأرضي، ولها حديقتها الخاصة بجوار المسبح. [استعرضوا جميع الغرف](/rooms).
## هل يمكنني إضافة سرير؟
نعم، يمكنكم إضافة أسرّة إلى أي غرفة (الحد الأقصى {bedMax}) بقيمة {bedPrice} للسرير في الليلة، قبل الضرائب والرسوم.
ويقيم الأطفال دون {childAge} سنوات مجاناً باستخدام الأسرّة الموجودة، وسرير الرضّع مجاني.
## هل التدخين مسموح؟
في الشرفات فقط، وليس داخل الغرف.
## هل يمكنني اصطحاب حيوان أليف؟
لا، لا يُسمح بالحيوانات الأليفة.
# الوصول والتنقل
## هل أحتاج إلى سيارة دفع رباعي؟
نعم، أو إلى سيارة كهربائية، لتجاوز نقطة تفتيش الشرطة في بركة الموز.
وإن لم تتوفر لديكم أي منهما، فاركنوا هناك واحجزوا سيارتنا بقيمة {transferPrice} للسيارة في كل اتجاه، قبل الضرائب والرسوم.
التفاصيل في صفحة [الوصول إلينا](/getting-here).
## هل توجد مواقف للسيارات؟
نعم، المواقف في الفندق مجانية.
## هل يمكنني زيارة ذا بيك من دون إقامة؟
نعم. [مقهانا](/the-peak) مفتوح للجميع يومياً من 07:00 إلى 22:00.
## هل تستقبلون المجموعات وفعاليات الشركات؟
نعم. تتسع قاعتنا لـ150 شخصاً، مع الإقامة أو من دونها. اطلبوا عرض سعر من [صفحة المجموعات](/groups).
## كيف أتواصل معكم؟
واتساب هو الأسرع: {whatsapp}. ويمكنكم الاتصال على {phone} أو الكتابة إلى {email} في أي وقت.
`,
    },
  },
};
