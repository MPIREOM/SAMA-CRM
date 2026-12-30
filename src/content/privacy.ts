import type { Locale } from "@/i18n/routing";

// The privacy page, one block per line as in the traveller pages
// (lib/guides/parse.ts). It says what the website really does: change the words
// here whenever that changes. The question marked META is followed by the switch.

/** The heading above the switch, per language; the page looks for it. */
export const META_HEADING: Record<Locale, string> = {
  en: "What do Facebook and Instagram learn?",
  ar: "ماذا يعرف فيسبوك وإنستغرام؟",
};

export const PRIVACY: Record<Locale, { intro: string; body: string }> = {
  en: {
    intro: "What we know about you when you visit this website or book a room, what we use it for, and how you can see it, change it or have it deleted.",
    body: `
## Who looks after your data?
Sama Hotel, run by Riyadh Al Jabal Al Akhdhar Trading LLC, CR No. 5138892, in Saih Qatanah, Jabal Al Akhdar, Oman. For anything about your data, write to {email} or on WhatsApp to {whatsapp}.
## What do you give us when you book?
- **Your booking:** your name, WhatsApp number, dates, rooms, the number of guests, and your email and requests if you add them. We use them to keep your room, confirm it and write to you about your stay.
- **Our offers:** only if you tick the box for them. Reply STOP at any time and they end.
We never ask for card details on this website. You pay at the hotel.
## What do we count when you visit?
We count which pages are opened, from which country and on what kind of device, and which website or ad a visit came from. This count uses no cookies, and we don't keep your IP address.
## ${META_HEADING.en}
Nothing from this website, unless you allow cookies for our ads. If you do, we tell Meta, our advertising partner and the company behind Facebook and Instagram, three things:
- **The pages you open:** with the dates and number of guests in your search
- **A booking form you open:** with the room and its price
- **A booking you make:** with its price and the number of rooms
Meta also receives your IP address and the type of your browser and device, and sets cookies (_fbp and _fbc) that last up to 90 days. If you have a Facebook or Instagram account, Meta can link the visit to it. We use this to see which ads bring guests and to show our ads to people who may like to stay with us. Meta keeps this data outside Oman and also uses it under its own [privacy policy](https://www.facebook.com/privacy/policy/).
We don't send Meta your name, phone number, email, booking number or requests with it. We ask again after six months, and you can change your answer here at any time:
## Who else handles your data?
Companies that work for us: they host the website and the bookings, send our emails, and carry and help answer our WhatsApp messages. The website and the bookings are kept on servers outside Oman.
We don't sell your data.
## What can you ask us for?
Under Oman's Personal Data Protection Law (Royal Decree 6/2022) you can ask us to:
- show you the data we hold about you and give you a copy
- correct it, bring it up to date or stop using it
- pass it to another company
- delete it, unless the law makes us keep it
You can also take back a yes you gave us. What happened before that stays lawful. Write to {email} or on WhatsApp to {whatsapp}.
`,
  },
  ar: {
    intro: "ما نعرفه عنكم عند زيارة هذا الموقع أو حجز غرفة، وفيمَ نستخدمه، وكيف تطّلعون عليه أو تعدّلونه أو تطلبون حذفه.",
    body: `
## من المسؤول عن بياناتكم؟
فندق سما، الذي تديره شركة رياض الجبل الأخضر للتجارة ش.م.م، سجل تجاري رقم 5138892، في سيح قطنة بالجبل الأخضر، سلطنة عُمان. لأي أمر يخص بياناتكم، راسلونا على {email} أو عبر واتساب {whatsapp}.
## ماذا تعطوننا عند الحجز؟
- **حجزكم:** اسمكم ورقم واتساب والتواريخ والغرف وعدد الضيوف، وبريدكم الإلكتروني وطلباتكم إن أضفتموها. نستخدمها لحفظ غرفتكم وتأكيد الحجز ومراسلتكم بشأن إقامتكم.
- **عروضنا:** فقط إذا اخترتم استلامها. ردّوا بكلمة «إيقاف» في أي وقت فتتوقف.
لا نطلب بيانات البطاقة على هذا الموقع أبداً. الدفع في الفندق.
## ماذا نحصي عند زيارتكم؟
نحصي الصفحات التي تُفتح، ومن أي بلد وعلى أي نوع من الأجهزة، والموقع أو الإعلان الذي جاءت منه الزيارة. لا يستخدم هذا الإحصاء ملفات تعريف الارتباط، ولا نحتفظ بعنوان الإنترنت (IP) الخاص بكم.
## ${META_HEADING.ar}
لا شيء من هذا الموقع ما لم تسمحوا بملفات تعريف الارتباط لإعلاناتنا. وإذا سمحتم، نخبر شريكنا الإعلاني ميتا، الشركة المالكة لفيسبوك وإنستغرام، بثلاثة أمور:
- **الصفحات التي تفتحونها:** ومعها تواريخ بحثكم وعدد الضيوف
- **نموذج الحجز عند فتحه:** ومعه الغرفة وسعرها
- **الحجز عند إتمامه:** ومعه السعر وعدد الغرف
وتتلقى ميتا أيضاً عنوان الإنترنت (IP) ونوع المتصفح والجهاز، وتضع ملفات تعريف ارتباط (_fbp و_fbc) تبقى حتى 90 يوماً. وإذا كان لديكم حساب في فيسبوك أو إنستغرام، فيمكن لميتا ربط الزيارة به. نستخدم ذلك لنعرف أي إعلان يأتي بالضيوف، ولنعرض إعلاناتنا على من قد يرغب في الإقامة لدينا. وتحفظ ميتا هذه البيانات خارج سلطنة عُمان، وتستخدمها أيضاً وفق [سياسة الخصوصية](https://www.facebook.com/privacy/policy/) الخاصة بها.
ولا نرسل معها إلى ميتا اسمكم أو رقم هاتفكم أو بريدكم الإلكتروني أو رقم حجزكم أو طلباتكم. نسألكم مجدداً بعد ستة أشهر، ويمكنكم تغيير إجابتكم هنا في أي وقت:
## من يتعامل مع بياناتكم أيضاً؟
شركات تعمل لحسابنا: تستضيف الموقع والحجوزات، وترسل رسائل البريد الإلكتروني، وتنقل رسائل واتساب وتساعد في الرد عليها. ويُحفظ الموقع والحجوزات على خوادم خارج سلطنة عُمان.
نحن لا نبيع بياناتكم.
## ماذا يمكنكم أن تطلبوا منا؟
بموجب قانون حماية البيانات الشخصية في سلطنة عُمان (المرسوم السلطاني رقم 6/2022) يمكنكم أن تطلبوا منا:
- إطلاعكم على بياناتكم لدينا وإعطاءكم نسخة منها
- تصحيحها أو تحديثها أو إيقاف استخدامها
- نقلها إلى جهة أخرى
- حذفها، ما لم يُلزمنا القانون بالاحتفاظ بها
ويمكنكم أيضاً سحب موافقة أعطيتموها، ويبقى ما جرى قبل ذلك صحيحاً. راسلونا على {email} أو عبر واتساب {whatsapp}.
`,
  },
};
