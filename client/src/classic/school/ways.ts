/** Addresses of the school, see docs/SCHOOL.md section 5. */
export const ways = {
  path: '/klasik/ders', test: '/klasik/ders/seviye', exam: '/klasik/ders/sinav', weak: '/klasik/ders/zayif', daily: '/bulmaca',
  lesson: (id: string) => `/klasik/ders/${id}`,
};
