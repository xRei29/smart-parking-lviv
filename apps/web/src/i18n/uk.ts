// All UI texts live in this file (Ukrainian). Step 11c moves them to i18next resources.
export const uk = {
  appTitle: "Smart Parking Lviv",
  panel: {
    visible: (count: number) => `На карті: ${count} майданчиків`,
    loading: "Завантажую майданчики…",
    error: "Не вдалося завантажити майданчики",
    retry: "Спробувати ще раз",
    empty: "У цій частині карти майданчиків немає. Наблизьте або перемістіть карту.",
    truncated: "Показано не всі майданчики: наблизьте карту.",
    styleError: "Не вдалося завантажити карту",
  },
  legend: {
    title: "Тарифні зони",
    perHour: (rate: number) => `${rate} грн/год`,
    free: "Безкоштовне паркування (OpenStreetMap)",
    freeHint: "пунктирна лінія",
    demoOccupancy: "Завантаженість на сайті змодельована (демо-дані).",
  },
  attribution: {
    osm: "© OpenStreetMap contributors (ODbL)",
    lots: "Майданчики: parking.lviv.ua (© ЛКП «Львівавтодор»)",
  },
};
