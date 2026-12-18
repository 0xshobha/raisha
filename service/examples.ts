export const examples = [
  {
    id: 'delivery',
    title: 'Delivery ETA',
    question: 'Why is a 30-minute trip taking 1,800 minutes?',
    unit: 'Seconds → minutes, rounded up',
    csv: '60,1,60\n61,2,61\n1800,30,1800',
    speech:
      'Local checks passed. Keep the patch on hold until its own SonarQube analysis is complete. A thirty minute delivery showed up as eighteen hundred minutes. The proposal returned thirty. All seven checks passed. The regression failed on the original. We left the legacy client alone because its units are undocumented.',
  },
  {
    id: 'retry',
    title: 'API retries',
    question: 'Why is a client retrying 1,000 times too soon?',
    unit: 'Retry-After seconds → scheduler milliseconds',
    csv: '1,1000,1\n5,5000,5\n2,2000,2',
    speech:
      'A retry delay of two seconds became two milliseconds. That can flood a service with requests. The fix waits two thousand milliseconds.',
  },
  {
    id: 'billing',
    title: 'Billing',
    question: 'Do we round down or to the nearest dollar?',
    unit: 'Cents → whole dollars, rounding unspecified',
    csv: '100,1,100\n101,1,101\n1000,10,1000\n201,2,201',
    speech: 'For billing, two rounding rules still fit. Ask for a boundary case before editing.',
  },
  {
    id: 'pages',
    title: 'Pagination',
    question: 'Does an empty list still need a first page?',
    unit: 'Items → pages of 100, with at least one page',
    csv: '100,1,100\n101,2,101\n0,1,0',
    speech: 'The last example caught a pagination error. Hold the change.',
  },
] as const;
export type ExampleId = (typeof examples)[number]['id'];
