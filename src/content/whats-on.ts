import type { Locale } from "@/i18n/routing";
import type { SeasonDates } from "@/lib/whats-on/calendar";

// The words and dates of /whats-on. The page shows the season that is on
// first, then the next ones, and drops an event after its `until` day (see
// src/lib/whats-on/calendar.ts). Text may hold [links](/page) like the
// traveller pages.
//
// Keep in step with src/content/guides/when-to-visit.ts and things-to-do.ts.

export interface SeasonText {
  title: string;
  /** Always a rough range: the weather moves it. */
  when: string;
  body: string;
  alt: string;
}

export interface Season extends SeasonDates {
  key: string;
  image: string;
  text: Record<Locale, SeasonText>;
}

// Where the months come from (read 29 Dec 2026):
//   blossom, walnuts, pomegranates: Oman Daily, a tree-by-tree calendar (print article 129661)
//   roses: Oman Observer 11 Apr 2026 (March to early May), Oman Daily 2 Apr 2026 (mid-March to early May)
//   apricots and figs: Al Roya 3 Jun and 29 Jun 2026; peaches, plums, pears, grapes: Oman Daily 15 Jul 2024
//   olives: Al Roya 21 Sep and 14 Dec 2026 (mid-September to mid-December)
export const SEASONS: readonly Season[] = [
  {
    key: "winter",
    from: "12-01",
    to: "02-29",
    best: "01-07",
    image: "/images/hotel/canyon-view.jpg",
    text: {
      en: {
        title: "Cold, clear winter days",
        when: "December to February",
        body: "Clear air, cold nights and long views. Walk the villages around midday, when it is warmest, swim in the heated main pool, and watch the sunset with a hot drink at [The Peak](/the-peak). Bring a warm jacket.",
        alt: "The canyon below Sama Hotel in clear evening light",
      },
      ar: {
        title: "شتاء بارد وصافٍ",
        when: "ديسمبر إلى فبراير",
        body: "هواء نقي وليالٍ باردة ومناظر بعيدة صافية. امشوا بين القرى وقت الظهيرة حين يدفأ الجو، واسبحوا في المسبح الرئيسي المدفأ، ثم شاهدوا الغروب مع مشروب ساخن في [ذا بيك](/the-peak). وأحضروا معكم معطفاً دافئاً.",
        alt: "الوادي أسفل فندق سما في ضوء المساء الصافي",
      },
    },
  },
  {
    key: "blossom",
    from: "02-01",
    to: "04-15",
    best: "03-18",
    image: "/images/hotel/terraces.jpg",
    text: {
      en: {
        title: "Fruit trees in flower",
        when: "February to mid-April",
        body: "Peach trees usually flower first, in February. Almonds and walnuts follow in March, and the pomegranates around the middle of April. You see them from [the path through the three villages](/things-to-do).",
        alt: "Green terraces and villages across from Sama Hotel",
      },
      ar: {
        title: "أشجار الفاكهة تزهر",
        when: "فبراير إلى منتصف أبريل",
        body: "يزهر الخوخ أولاً، وعادةً في فبراير، ثم اللوز والجوز في مارس، ثم الرمان في منتصف أبريل تقريباً. وترونها من [الممر بين القرى الثلاث](/things-to-do).",
        alt: "المدرجات الخضراء والقرى المقابلة لفندق سما",
      },
    },
  },
  {
    key: "roses",
    from: "03-25",
    to: "05-05",
    best: "04-12",
    image: "/images/hotel/roses.jpg",
    text: {
      en: {
        title: "The rose harvest",
        when: "Late March to early May",
        body: "Pink Damask roses open on the village terraces, with the most flowers around the middle of April. Families pick them at dawn and heat the petals in clay ovens to make rose water. Ask our reception where you can watch.",
        alt: "White roses in the garden of Sama Hotel",
      },
      ar: {
        title: "قطف الورد",
        when: "أواخر مارس إلى أوائل مايو",
        body: "يتفتح الورد المحمدي على مدرجات القرى، ويكثر في منتصف أبريل تقريباً. يقطفه الأهالي مع الفجر ويقطّرون منه ماء الورد في أفران الطين. اسألوا موظفي الاستقبال عن المكان الذي يمكنكم فيه مشاهدة التقطير.",
        alt: "ورد أبيض في حديقة فندق سما",
      },
    },
  },
  {
    key: "fruit",
    from: "05-25",
    to: "08-31",
    best: "07-08",
    image: "/images/hotel/pool-morning.jpg",
    text: {
      en: {
        title: "Summer fruit and cool evenings",
        when: "Late May to August",
        body: "Apricots come first, from the end of May. Figs follow in June, then peaches, plums, pears and grapes in July and August. It is about ten degrees cooler here than on the coast, so you can sit outside in the evening.",
        alt: "The pool at Sama Hotel in the morning",
      },
      ar: {
        title: "فواكه الصيف وأمسيات لطيفة",
        when: "أواخر مايو إلى أغسطس",
        body: "يبدأ الموسم بالمشمش في أواخر مايو، ثم التين في يونيو، ثم الخوخ والبرقوق والكمثرى والعنب في يوليو وأغسطس. والجو هنا أبرد من الساحل بنحو عشر درجات، فتطيب الجلسات في الهواء الطلق مساءً.",
        alt: "مسبح فندق سما في الصباح",
      },
    },
  },
  {
    key: "pomegranates",
    from: "08-15",
    to: "10-31",
    best: "09-09",
    image: "/images/hotel/terraces-2.jpg",
    text: {
      en: {
        title: "The pomegranate harvest",
        when: "August to October",
        body: "Al Jabal Al Akhdar is known across Oman for its pomegranates. Picking starts in August and carries on into October, and you will find the fruit for sale in the villages. Walnuts ripen at about the same time, from the end of August.",
        alt: "Village terraces at sunset, seen from Sama Hotel",
      },
      ar: {
        title: "حصاد الرمان",
        when: "أغسطس إلى أكتوبر",
        body: "يشتهر الجبل الأخضر برمّانه في عُمان كلها. يبدأ القطف في أغسطس ويستمر إلى أكتوبر، وتجدون الرمان معروضاً للبيع في القرى. وينضج الجوز في الفترة نفسها تقريباً، من أواخر أغسطس.",
        alt: "مدرجات القرى وقت الغروب من فندق سما",
      },
    },
  },
  {
    key: "olives",
    from: "09-15",
    to: "12-15",
    best: "10-14",
    image: "/images/hotel/garden.jpg",
    text: {
      en: {
        title: "The olive harvest",
        when: "Mid-September to mid-December",
        body: "Farmers pick the olives on the terraces and take them to the mountain's own presses to make oil. October and November are clear, dry and mild, which is good weather for [the village walk](/things-to-do).",
        alt: "Olive trees in the garden of Sama Hotel",
      },
      ar: {
        title: "حصاد الزيتون",
        when: "منتصف سبتمبر إلى منتصف ديسمبر",
        body: "يقطف المزارعون الزيتون من المدرجات وينقلونه إلى معاصر الجبل لاستخراج الزيت. ويكون الجو في أكتوبر ونوفمبر صحواً وجافاً ومعتدلاً، وهو وقت مناسب [للمشي بين القرى](/things-to-do).",
        alt: "أشجار الزيتون في حديقة فندق سما",
      },
    },
  },
];

export interface MountainEvent {
  key: string;
  /** Last day on the page, YYYY-MM-DD: the event's last day, or the day before it usually starts while this year's dates are unknown. */
  until: string;
  /** True once the organiser has published this year's dates (then `when` holds them). */
  announced: boolean;
  text: Record<Locale, { title: string; when: string; body: string }>;
}

// Only what a news report or the organiser says, never a guess. Sources (read 29 Dec 2026):
//   capital: Oman News Agency 10 Sep 2026; Times of Oman 9 Dec 2026 (opening date not set)
//   roses: Oman Daily 2 Apr 2026
//   festival: Oman Observer 2 Aug 2026, Al Shabiba 7 Jun 2026
//   rummana: Platinumlist ticket page, Oman Observer 9 Aug 2026
//   utmb: Times of Oman 8 Dec 2026
export const EVENTS: readonly MountainEvent[] = [
  {
    key: "capital",
    until: "2027-12-31",
    announced: true,
    text: {
      en: {
        title: "Gulf Tourism Capital 2027",
        when: "All of 2027",
        body: "Al Jabal Al Akhdar was chosen as the Gulf Tourism Capital for 2027. The Ministry of Heritage and Tourism plans a programme of events through the year, and its dates aren't out yet.",
      },
      ar: {
        title: "عاصمة السياحة الخليجية 2027",
        when: "طوال عام 2027",
        body: "اختير الجبل الأخضر عاصمةً للسياحة الخليجية لعام 2027. وتخطط وزارة التراث والسياحة لبرنامج فعاليات يمتد طوال العام، ولم تُعلن مواعيده بعد.",
      },
    },
  },
  {
    key: "roses",
    until: "2027-03-24",
    announced: false,
    text: {
      en: {
        title: "Rose season events",
        when: "In 2026: 1 to 18 April",
        body: "Shows, competitions and stalls with local rose products in the celebrations square in Saih Qatanah.",
      },
      ar: {
        title: "فعاليات موسم ربيع الورد",
        when: "في 2026: من 1 إلى 18 أبريل",
        body: "عروض ومسابقات ومعرض لمنتجات الورد المحلية في ميدان الاحتفالات في سيح قطنة.",
      },
    },
  },
  {
    key: "festival",
    until: "2027-07-14",
    announced: false,
    text: {
      en: {
        title: "Al Jabal Al Akhdar Festival",
        when: "In 2026: mid-July to 29 August",
        body: "Daily shows, family games and stalls run by farmers, families and small businesses.",
      },
      ar: {
        title: "مهرجان الجبل الأخضر",
        when: "في 2026: من منتصف يوليو إلى 29 أغسطس",
        body: "عروض يومية وألعاب للعائلات وأركان بيع للمزارعين والأسر المنتجة والمؤسسات الصغيرة.",
      },
    },
  },
  {
    key: "rummana",
    until: "2027-08-05",
    announced: false,
    text: {
      en: {
        title: "Rummana season",
        when: "In 2026: 6 August to 25 September, Thursday to Saturday",
        body: "A farm in Saih Qatanah opens in the evenings for picking figs and pomegranates, with a café and a farm shop. The hotel doesn't sell the tickets.",
      },
      ar: {
        title: "موسم رمانة",
        when: "في 2026: من 6 أغسطس إلى 25 سبتمبر، من الخميس إلى السبت",
        body: "مزرعة في سيح قطنة تفتح أبوابها مساءً لقطف التين والرمان، وفيها مقهى ومتجر لمنتجات المزرعة. وتذاكرها لا تُباع في الفندق.",
      },
    },
  },
  {
    key: "utmb",
    until: "2027-11-30",
    announced: false,
    text: {
      en: {
        title: "Oman by UTMB",
        when: "In 2026: 10 to 12 December",
        body: "Mountain trail races from 21.5 to 154 km through Al Hamra, Nizwa, Izki and Al Jabal Al Akhdar.",
      },
      ar: {
        title: "سباق عُمان الجبلي (Oman by UTMB)",
        when: "في 2026: من 10 إلى 12 ديسمبر",
        body: "سباقات جري جبلية من 21.5 إلى 154 كم تمر بالحمراء ونزوى وإزكي والجبل الأخضر.",
      },
    },
  },
];

export const WHATS_ON_TEXT: Record<Locale, { metaTitle: string; metaDescription: string; title: string; intro: string; notes: string[] }> = {
  en: {
    metaTitle: "What's on in Jabal Al Akhdar: seasons and events | Sama Hotel",
    metaDescription: "Roses in April, pomegranates from August, olives in autumn, and the events on the mountain. See what is on now in Jabal Al Akhdar and what comes next.",
    title: "What's on in Jabal Al Akhdar",
    intro: "Something is in flower or being picked here in almost every month. This is what is on now, and what to come back for.",
    notes: [
      "**These are the usual months.** The weather moves them a little each year, so ask us before you plan a trip around a harvest.",
      "**The orchards belong to local families.** Stay on the path, buy fruit instead of picking it, and ask before you photograph anyone.",
      "**Before you drive up,** read about [the weather and what to wear](/when-to-visit) and [the road and the checkpoint](/getting-here).",
    ],
  },
  ar: {
    metaTitle: "ماذا يحدث في الجبل الأخضر: المواسم والفعاليات | فندق سما",
    metaDescription: "الورد في أبريل، والرمان من أغسطس، والزيتون في الخريف، وفعاليات الجبل. اعرفوا ماذا يحدث الآن في الجبل الأخضر وما الموسم القادم.",
    title: "ماذا يحدث في الجبل الأخضر؟",
    intro: "في كل شهر تقريباً شيء يزهر أو يُقطف هنا. إليكم ما يحدث الآن، وما يستحق أن تعودوا من أجله.",
    notes: [
      "**هذه هي الأشهر المعتادة.** يغيّرها الطقس قليلاً كل عام، فاسألونا قبل أن تخططوا لرحلتكم حول موسم معيّن.",
      "**المزارع ملك للأهالي.** ابقوا على الممر، واشتروا الثمار بدلاً من قطفها، واستأذنوا قبل تصوير أي شخص.",
      "**قبل الصعود،** اقرؤوا عن [الطقس وماذا تلبسون](/when-to-visit) وعن [الطريق ونقطة التفتيش](/getting-here).",
    ],
  },
};
