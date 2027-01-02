import type { Guide } from "./types";

// Zipline limits: the stricter ones where www.apexzipline.com gives two (its
// terms say 50 to 100 kg, its questions say 120 kg).
export const families: Guide = {
  image: "/images/hotel/terraces-kids.jpg",
  actions: ["book", "rooms", "whatsapp"],
  text: {
    en: {
      metaTitle: "Jabal Al Akhdar with kids: what to do | Sama Hotel",
      metaDescription:
        "Pools, parks, easy village walks and the zipline: what children can do in Jabal Al Akhdar, plus the best rooms for a family at Sama Hotel.",
      title: "Jabal Al Akhdar with kids",
      intro:
        "Jabal Al Akhdar is an easy mountain to enjoy with children. The air is cool, the village path is easy, and at Sama Hotel there is a shallow pool and a children's park just outside your room.",
      body: `
## What can children do at the hotel?
- **Swim:** a shallow children's pool sits beside the main pool. The main pool is outdoors, open all the time and heated in winter.
- **Play:** the children's park is inside the hotel.
- **Have a treat:** [The Peak](/the-peak), our coffee shop, serves cakes and fresh juices on the terrace from 07:00 to 22:00.
## What can we do nearby with children?
- **Jabal Al Akhdar Park:** a public park in Saih Qatanah, our town, with a large play area, lawns and paths. It opened in August 2025.
- **The village walk:** Al Aqar, Al Ain and Al Shraija sit on green terraces below the hotel. The path is easy but has quite a few steps, so bring a baby carrier instead of a stroller. You can turn back whenever you like.
- **Wadi Bani Habib:** an old, empty mud-brick village among walnut and pomegranate trees, a drive from the hotel. About 200 uneven steps lead down to it, so it suits older children better. Stay outside the old houses, because the walls are fragile.
The terraces and viewpoints have open edges. Hold small children's hands there.
## Can children ride the zipline?
Yes, from the age of 12, with a parent's or guardian's consent. Every rider must weigh 50 to 100 kg and be at least 122 cm tall.
APEX Zipline starts inside the hotel and flies 310 metres over the terraces. Riders need closed shoes, and rides depend on the weather. Book at [www.apexzipline.com](https://www.apexzipline.com).
## Which room is best for a family?
- **Family Deluxe Room:** 2 adults and 2 children, with a king bed and extra beds if you add them
- **Sama Suite:** 4 adults and 2 children, with two bedrooms
- **Deluxe Room:** 2 adults and 1 child
- **Chalet:** 2 adults and 2 children, on the ground floor with its own garden. It is next to the pool, so keep an eye on little ones.
## Do children stay free?
Children under {childAge} stay free in their parents' room when they use the beds already there. A cot for a baby is free.
You can add up to {bedMax} extra beds to a room for {bedPrice} per bed, per night, before taxes and fees.
## What should we pack for the children?
Bring a warm layer for the evening in any month, and proper jackets from November to March. Closed shoes with a good grip help on the village steps. Pack swimwear all year.
`,
    },
    ar: {
      metaTitle: "الجبل الأخضر مع الأطفال: ماذا تفعلون؟ | فندق سما",
      metaDescription:
        "مسابح وحدائق ومشي سهل بين القرى: ماذا يفعل الأطفال في الجبل الأخضر، وأنسب الغرف للعائلات في فندق سما.",
      title: "الجبل الأخضر مع الأطفال",
      intro:
        "الجبل الأخضر وجهة مريحة للعائلات. فالهواء عليل، والمشي بين القرى سهل، وفي فندق سما مسبح ضحل وحديقة للأطفال على بُعد خطوات من غرفتكم.",
      body: `
## ماذا يفعل الأطفال في الفندق؟
- **السباحة:** مسبح ضحل للأطفال بجانب المسبح الرئيسي. والمسبح الرئيسي خارجي، ومفتوح في كل الأوقات، ومدفأ شتاءً.
- **اللعب:** حديقة الأطفال داخل الفندق.
- **شيء لذيذ:** يقدّم مقهانا [ذا بيك](/the-peak) الكيك والعصائر الطازجة على الشرفة من 07:00 إلى 22:00.
## ماذا نفعل مع الأطفال بالقرب من الفندق؟
- **حديقة الجبل الأخضر:** حديقة عامة في سيح قطنة، بلدتنا، فيها منطقة ألعاب واسعة ومسطحات خضراء وممرات للمشي. افتُتحت في أغسطس 2025.
- **المشي بين القرى:** تقع العقر والعين والشريجة على مدرجات خضراء أسفل الفندق. الممر سهل لكن فيه عدداً من الدرجات، لذا فإن حمّالة الأطفال أنسب من العربة. ويمكنكم العودة متى شئتم.
- **وادي بني حبيب:** قرية طينية قديمة مهجورة بين أشجار الجوز والرمان، تصلون إليها بالسيارة من الفندق. ينزل إليها نحو 200 درجة غير مستوية، لذا فهي أنسب للأطفال الأكبر سناً. ابقوا خارج البيوت القديمة لأن جدرانها هشّة.
حواف المدرجات والمطلات مكشوفة، فأمسكوا بأيدي الأطفال الصغار هناك.
## هل يمكن للأطفال ركوب السلك الانزلاقي؟
نعم، من عمر 12 سنة وبموافقة ولي الأمر. ويجب أن يكون وزن الراكب بين 50 و100 كجم، وألا يقل طوله عن 122 سم.
ينطلق السلك الانزلاقي أبكس (APEX Zipline) من داخل الفندق ويمتد 310 أمتار فوق المدرجات. يلزم ارتداء حذاء مغلق، وتعتمد الرحلات على حالة الطقس. احجزوا عبر [www.apexzipline.com](https://www.apexzipline.com).
## ما أفضل غرفة للعائلة؟
- **الغرفة العائلية ديلوكس:** بالغان وطفلان، بسرير كينغ مع إمكانية إضافة أسرّة
- **جناح سما:** 4 بالغين وطفلان، بغرفتي نوم
- **غرفة ديلوكس:** بالغان وطفل
- **الشاليه:** بالغان وطفلان، في الطابق الأرضي وله حديقته الخاصة. وهو بجوار المسبح، فانتبهوا للصغار.
## هل يقيم الأطفال مجاناً؟
يقيم الأطفال دون {childAge} سنوات مجاناً في غرفة والديهم باستخدام الأسرّة الموجودة. وسرير الرضّع مجاني.
ويمكنكم إضافة أسرّة إلى الغرفة (الحد الأقصى {bedMax}) بقيمة {bedPrice} للسرير في الليلة، قبل الضرائب والرسوم.
## ماذا نحضر للأطفال؟
أحضروا ملابس دافئة للمساء في أي شهر، ومعاطف من نوفمبر إلى مارس. والأحذية المغلقة ذات النعل الثابت مفيدة على درجات القرى. ولا تنسوا ملابس السباحة طوال العام.
`,
    },
  },
};
