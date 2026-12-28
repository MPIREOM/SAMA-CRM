import type { Guide } from "./types";

export const gettingHere: Guide = {
  image: "/images/hotel/aerial-canyon.jpg",
  actions: ["book", "maps", "whatsapp"],
  text: {
    en: {
      metaTitle: "Do you need a 4WD for Jabal Al Akhdar? | Sama Hotel",
      metaDescription:
        "Only 4WD and electric cars may pass the Birkat Al Mouz checkpoint. Drive times from Muscat and Nizwa, rental cars, and our 4WD transfer to Sama Hotel.",
      title: "Getting to Sama Hotel: the road up Jabal Al Akhdar",
      intro:
        "You need a 4WD or an electric car to drive up Jabal Al Akhdar. The police check cars at Birkat Al Mouz, at the foot of the mountain, and other two-wheel-drive cars have to stop there. If you have neither, park at the checkpoint and we will drive you up.",
      body: `
## How long does it take to get to the hotel?
About two hours from Muscat. Take the road to Nizwa, turn off for Birkat Al Mouz, then climb.
- **Muscat to the hotel:** about 2 hours
- **Nizwa to the checkpoint:** about 30 minutes
- **Checkpoint to the hotel:** about 30 minutes
## What happens at the police checkpoint?
The police look at your car and may ask for your driving licence and the car's registration papers. Keep both within reach. In a rental car, bring the rental agreement too.
## What if I don't have a 4WD?
Leave your car in the car park at the checkpoint, and our 4WD will take you and your luggage to the hotel. After check-out, we take you back down to your car.
- **Price:** {transferPrice} per car each way, or {transferBoth} both ways, before taxes and fees
- **Space:** up to {transferGuests} guests in each car
- **How to book:** add it when you book your room, and tell us what time you expect to arrive
## Can I drive up in a rental car?
Yes, if the car is a real 4WD or fully electric. Many SUVs look like a 4WD but only drive two wheels, so ask the rental company before you pay. Ask too whether they allow the car on the mountain road.
## Can electric cars go up?
Yes, electric cars may go up, even without 4WD. Charge the car well before the climb, because the road is long and steep.
## Is the road difficult?
The road to the hotel is paved, but it is long and steep, with many bends. A few habits make it easy:
- Use a low gear, above all on the way down, so that your brakes stay cool.
- Don't overtake on the bends.
- Drive up in daylight if it is your first time.
- After heavy rain, ask us about the road before you leave.
## Where can I fill up?
Fill up in Nizwa or Birkat Al Mouz before the climb. There is also a petrol station on top of the mountain, near the hotel.
## Can a group come by bus?
A bus can bring you as far as the checkpoint. From there, your group goes up in 4WD cars. Tell us your numbers on the [Groups page](/groups) and we will plan it with you.
`,
    },
    ar: {
      metaTitle: "هل يحتاج الجبل الأخضر إلى سيارة دفع رباعي؟ | فندق سما",
      metaDescription:
        "لا تتجاوز نقطة التفتيش في بركة الموز إلا سيارات الدفع الرباعي والكهربائية. مدة الطريق من مسقط ونزوى، والسيارات المستأجرة، وخدمة النقل إلى فندق سما.",
      title: "الوصول إلى فندق سما: طريق الجبل الأخضر",
      intro:
        "تحتاجون إلى سيارة دفع رباعي أو سيارة كهربائية للصعود إلى الجبل الأخضر. تتحقق الشرطة من السيارات عند نقطة التفتيش في بركة الموز أسفل الجبل، ولا يُسمح لسيارات الدفع الثنائي الأخرى بالصعود. إن لم تتوفر لديكم أي منهما، فاركنوا سيارتكم عند نقطة التفتيش ونحن نصعد بكم.",
      body: `
## كم يستغرق الطريق إلى الفندق؟
نحو ساعتين من مسقط. اسلكوا طريق نزوى، ثم اتجهوا إلى بركة الموز، ومنها يبدأ الصعود.
- **من مسقط إلى الفندق:** نحو ساعتين
- **من نزوى إلى نقطة التفتيش:** نحو 30 دقيقة
- **من نقطة التفتيش إلى الفندق:** نحو 30 دقيقة
## ماذا يحدث عند نقطة التفتيش؟
يتحقق أفراد الشرطة من نوع السيارة، وقد يطلبون رخصة القيادة وملكية السيارة، فاجعلوهما في متناول اليد. وإن كانت السيارة مستأجرة، فأحضروا عقد الإيجار أيضاً.
## ماذا لو لم تكن لديّ سيارة دفع رباعي؟
اتركوا سيارتكم في موقف نقطة التفتيش، وستقلّكم سيارة الدفع الرباعي التابعة لنا مع أمتعتكم إلى الفندق. وبعد تسجيل المغادرة نعيدكم إلى سيارتكم.
- **السعر:** {transferPrice} للسيارة في كل اتجاه، أو {transferBoth} ذهاباً وإياباً، قبل الضرائب والرسوم
- **السعة:** حتى {transferGuests} نزلاء في السيارة الواحدة
- **طريقة الحجز:** أضيفوا الخدمة عند حجز الغرفة، وأخبرونا بوقت وصولكم المتوقع
## هل يمكنني الصعود بسيارة مستأجرة؟
نعم، إذا كانت سيارة دفع رباعي فعلاً أو كهربائية بالكامل. فكثير من سيارات الـSUV تبدو سيارات دفع رباعي لكنها تعمل بالدفع الثنائي، لذا اسألوا شركة التأجير قبل الدفع، وتأكدوا أيضاً من أنها تسمح باستخدام السيارة على طريق الجبل.
## هل يمكن للسيارات الكهربائية الصعود؟
نعم، يُسمح للسيارات الكهربائية بالصعود، حتى من دون دفع رباعي. اشحنوا السيارة جيداً قبل الصعود، فالطريق طويل وشديد الانحدار.
## هل الطريق صعب؟
الطريق إلى الفندق معبّد، لكنه طويل وشديد الانحدار وكثير المنعطفات. وهذه نصائح تسهّل عليكم القيادة:
- استخدموا غياراً منخفضاً، وخصوصاً عند النزول، حتى لا ترتفع حرارة المكابح.
- لا تتجاوزوا السيارات عند المنعطفات.
- اصعدوا نهاراً إن كانت هذه زيارتكم الأولى.
- بعد الأمطار الغزيرة، اسألونا عن حالة الطريق قبل انطلاقكم.
## أين أتزود بالوقود؟
تزوّدوا بالوقود في نزوى أو بركة الموز قبل الصعود. وتوجد أيضاً محطة وقود أعلى الجبل بالقرب من الفندق.
## هل يمكن لمجموعة أن تأتي بالحافلة؟
تصل الحافلة إلى نقطة التفتيش، ومن هناك تصعد المجموعة بسيارات الدفع الرباعي. أخبرونا بعددكم في [صفحة المجموعات](/groups) وسنرتب ذلك معكم.
`,
    },
  },
};
