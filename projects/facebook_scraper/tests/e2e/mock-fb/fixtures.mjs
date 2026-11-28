/**
 * Opaque-box Mock Facebook Fixture Definitions & Client Simulator Script Builder.
 * Produces Group, Page, Profile (numeric ID & vanity), and edge-case feeds
 * matching real Facebook DOM landmarks, Relay /api/graphql/ traffic, React props,
 * virtualized DOM recycling, hover-for-href timestamps, +N lightboxes, and EN/TH/BE dates.
 */

export function buildRoutesCatalog(port) {
  const originFb = `https://www.facebook.com:${port}`;
  const originImg = `https://scontent.fbcdn.net:${port}`;
  const originVid = `https://video.fbcdn.net:${port}`;

  const long40k = 'LONG_CELL_TEXT_' + 'กขคงจฉชซญฎฏฐฑฒณดตถทธนบปผฝพฟภมยรลวศษสหฬอฮ_ABC123_'.repeat(850);

  const viral120Comments = Array.from({ length: 120 }, (_, i) => ({
    id: `c_1001006_${i + 1}`,
    author: `Viral Commenter ${i + 1}`,
    authorUrl: `${originFb}/user.viral.${i + 1}`,
    timestamp: `${(i % 55) + 1} mins`,
    text: `Viral comment #${i + 1} discussing Thai developer tooling and extensions.`,
    depth: 0,
    replies: []
  }));

  const groupPosts = [
    // Batch 1 (1-4)
    {
      id: '1001001',
      permalink: `/groups/devthailand2026/posts/1001001/`,
      author: 'Somchai Admin',
      authorUrl: `${originFb}/somchai.admin`,
      isPinned: true,
      pinnedLabel: 'Pinned',
      timestampText: '15 มิถุนายน 2568 เวลา 15:00 น.',
      creationTimeUnix: 1749974400, // 2025-06-15T08:00:00Z
      text: 'Welcome to Dev Thailand 2026! Please read the pinned community rules before posting.',
      images: [`${originImg}/v/img_01.jpg`],
      noiseAssets: [
        `${originImg}/t39.30808-1/p50x50/avatar.jpg`,
        `${originFb}/images/emoji.php/v9/t1/1/16/1f600.png`,
        `${originFb}/rsrc.php/v3/y1/r/icon.png`
      ],
      engagement: { reactions: 42, comments: 0, shares: 2 },
      comments: []
    },
    {
      id: '1001002',
      permalink: `/groups/devthailand2026/posts/1001002/`,
      author: 'Nattapong Dev',
      authorUrl: `${originFb}/nattapong.dev`,
      timestampText: 'Yesterday at 10:15',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 86400,
      truncatedPreview: 'Building production Chrome Extensions in 2026 requires careful Manifest V3 design, persistent Side Panels, IndexedDB binary staging, and resilient DOM traversal across virtualized',
      seeMoreLabel: 'See more',
      fullText:
        'Building production Chrome Extensions in 2026 requires careful Manifest V3 design, persistent Side Panels, IndexedDB binary staging, and resilient DOM traversal across virtualized feeds. Check our release notes at https://nodejs.org/en/blog and official docs.',
      links: [
        { label: 'https://nodejs.org/en/blog', href: 'https://nodejs.org/en/blog', hiddenBehindSeeMore: true },
        {
          label: 'Chrome Extension Docs',
          href: `https://l.facebook.com/l.php?u=${encodeURIComponent('https://developer.chrome.com/docs/extensions')}&h=AT0Mock`,
          hiddenBehindSeeMore: true
        }
      ],
      album: {
        visibleCount: 4,
        plusLabel: '+2',
        nextAria: 'Next photo',
        closeAria: 'Close',
        photos: [
          `${originImg}/v/album_01.jpg`,
          `${originImg}/v/album_02.jpg`,
          `${originImg}/v/album_03.jpg`,
          `${originImg}/v/album_04.jpg`,
          `${originImg}/v/album_05.jpg`
        ]
      },
      engagement: { reactions: 128, comments: 2, shares: 14 },
      comments: [
        {
          id: 'c_1001002_1',
          author: 'Kanya Code',
          authorUrl: `${originFb}/kanya.code`,
          timestamp: '10 hrs',
          text: 'Great architecture breakdown! Very helpful.',
          depth: 0,
          replies: []
        },
        {
          id: 'c_1001002_2',
          author: 'Ananda QA',
          authorUrl: `${originFb}/ananda.qa`,
          timestamp: '8 hrs',
          text: 'Love the photo gallery examples.',
          depth: 0,
          replies: []
        }
      ]
    },
    {
      id: '1001003',
      permalink: `/groups/devthailand2026/posts/1001003/`,
      author: 'Ploy VideoLab',
      authorUrl: `${originFb}/ploy.videolab`,
      timestampText: '25 พฤศจิกายน 2569 เวลา 14:30 น.',
      creationTimeUnix: 1795617000, // 2026-11-25T14:30:00+07:00 -> 2026-11-25T07:30:00Z
      text: 'Demo video: Progressive MP4 resolution captured via Relay GraphQL + React Props even when <video> renders a blob: URL.',
      videos: [
        {
          id: 'vid_1001003',
          domSrc: `blob:${originFb}/mock-uuid-1001003`,
          hdUrl: `${originVid}/v/sample_hd.mp4`,
          sdUrl: `${originVid}/v/sample_sd.mp4`,
          poster: `${originImg}/v/img_03.jpg`,
          streamOnly: false
        }
      ],
      engagement: { reactions: 85, comments: 1, shares: 9 },
      comments: [
        {
          id: 'c_1001003_1',
          author: 'Bank Stream',
          authorUrl: `${originFb}/bank.stream`,
          timestamp: '1 hr',
          text: 'HD stream plays smoothly!',
          depth: 0,
          replies: []
        }
      ]
    },
    {
      id: '1001004',
      permalink: `/groups/devthailand2026/posts/1001004/`,
      author: 'Mee Architecture',
      authorUrl: `${originFb}/mee.arch`,
      timestampText: '6 hrs',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 6 * 3600,
      text: 'Discussion thread: How do you handle nested comments, sort dropdowns, and comment attachments cleanly?',
      sortOptions: ['Most relevant', 'All comments'],
      initialVisibleComments: 2,
      pageSizeComments: 3, // Most relevant=2; All comments shows 5; View more shows remaining 2 (7 total top-level)
      engagement: { reactions: 64, comments: 10, shares: 5 },
      comments: [
        {
          id: 'c_1001004_1',
          author: 'Top Reviewer',
          authorUrl: `${originFb}/top.reviewer`,
          timestamp: '5 hrs',
          text: 'Always switch from Most relevant to All comments first.',
          depth: 0,
          replies: []
        },
        {
          id: 'c_1001004_2',
          author: 'Nested Starter',
          authorUrl: `${originFb}/nested.starter`,
          timestamp: '4 hrs',
          text: 'Here is a thread with nested replies at depth 1 and depth 2.',
          depth: 0,
          repliesButtonLabel: 'View 3 replies',
          replies: [
            {
              id: 'c_1001004_2_1',
              author: 'Reply Level One A',
              authorUrl: `${originFb}/reply.1a`,
              timestamp: '3 hrs',
              text: 'Depth 1 reply A confirming parent_comment_id linkage.',
              depth: 1,
              replies: [
                {
                  id: 'c_1001004_2_1_1',
                  author: 'Reply Level Two',
                  authorUrl: `${originFb}/reply.2`,
                  timestamp: '2 hrs',
                  text: 'Depth 2 nested reply inside thread.',
                  depth: 2,
                  replies: []
                }
              ]
            },
            {
              id: 'c_1001004_2_2',
              author: 'Reply Level One B',
              authorUrl: `${originFb}/reply.1b`,
              timestamp: '2 hrs',
              text: 'Depth 1 reply B.',
              depth: 1,
              replies: []
            }
          ]
        },
        {
          id: 'c_1001004_3',
          author: 'Media Commenter',
          authorUrl: `${originFb}/media.commenter`,
          timestamp: '3 hrs',
          text: 'Attached architecture diagram and reference doc: https://example.org/docs',
          links: [{ label: 'https://example.org/docs', href: 'https://example.org/docs' }],
          images: [`${originImg}/v/cmt_img_01.png`],
          depth: 0,
          replies: []
        },
        {
          id: 'c_1001004_4',
          author: 'Thai Commenter',
          authorUrl: `${originFb}/thai.commenter`,
          timestamp: '2 hrs',
          truncatedPreview: 'ความคิดเห็นภาษาไทยแบบยาวที่ถูกย่อไว้เพื่อทดสอบปุ่ม',
          seeMoreLabel: 'ดูเพิ่มเติม',
          text: 'ความคิดเห็นภาษาไทยแบบยาวที่ถูกย่อไว้เพื่อทดสอบปุ่มดูเพิ่มเติมในคอมเมนต์จนครบถ้วนสมบูรณ์ 100%',
          depth: 0,
          replies: []
        },
        {
          id: 'c_1001004_5',
          author: 'Fifth Commenter',
          authorUrl: `${originFb}/fifth.commenter`,
          timestamp: '1 hr',
          text: 'Fifth top-level comment loaded under All comments.',
          depth: 0,
          replies: []
        },
        {
          id: 'c_1001004_6',
          author: 'Paginated Six',
          authorUrl: `${originFb}/paginated.6`,
          timestamp: '45 mins',
          text: 'Sixth comment revealed after clicking View more comments.',
          depth: 0,
          replies: []
        },
        {
          id: 'c_1001004_7',
          author: 'Paginated Seven',
          authorUrl: `${originFb}/paginated.7`,
          timestamp: '30 mins',
          text: 'Seventh comment revealed after clicking View more comments.',
          depth: 0,
          replies: []
        }
      ]
    },
    // Batch 2 (5-8)
    {
      id: '1001005',
      permalink: `/groups/devthailand2026/posts/1001005/`,
      author: 'MSE Streamer',
      authorUrl: `${originFb}/mse.streamer`,
      timestampText: '5 hrs',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 5 * 3600,
      text: 'This post uses a DASH/MSE blob stream with no direct progressive MP4 fallback.',
      videos: [
        {
          id: 'vid_1001005',
          domSrc: `blob:${originFb}/mock-mse-only-1001005`,
          dashManifest: `${originVid}/v/stream.mpd`,
          streamOnly: true
        }
      ],
      engagement: { reactions: 19, comments: 0, shares: 1 },
      comments: []
    },
    {
      id: '1001006',
      permalink: `/groups/devthailand2026/posts/1001006/`,
      author: 'Viral Thread Host',
      authorUrl: `${originFb}/viral.host`,
      timestampText: '4 hrs',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 4 * 3600,
      text: 'Mega discussion thread with 120 paginated comments to test maxCommentsPerPost and loop safety.',
      sortOptions: ['Most relevant', 'All comments'],
      initialVisibleComments: 20,
      pageSizeComments: 20,
      engagement: { reactions: 512, comments: 120, shares: 44 },
      comments: viral120Comments
    },
    {
      id: '1001007',
      permalink: `/groups/devthailand2026/posts/1001007/`,
      author: 'Unicode Tester 🇹🇭',
      authorUrl: `${originFb}/unicode.tester`,
      timestampText: '3 hrs',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 3 * 3600,
      text: 'ทดสอบภาษาไทย 🚀🔥 & <script>alert(1)</script> "quotes" , commas =SUM(1,2)',
      codeBlockWithFakeSeeMore: '<code>if (btn.textContent === "See more") return;</code>',
      engagement: { reactions: 33, comments: 0, shares: 3 },
      comments: []
    },
    {
      id: '1001008',
      permalink: `/groups/devthailand2026/posts/1001008/`,
      hoverPermalink: true,
      author: 'Hover Link Author',
      authorUrl: `${originFb}/hover.author`,
      timestampText: '3 hrs',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 3 * 3600,
      text: 'Post with hover-for-href timestamp, shared post wrapper, valid image, 404 image, and HTML-as-MP4 login wall.',
      sharedPost: {
        author: 'Original Shared Author',
        text: 'Shared inner article content that must stay attached to parent post and NOT become a separate top-level post.'
      },
      images: [
        `${originImg}/v/img_08.jpg`,
        `${originImg}/v/404_missing.jpg`
      ],
      videos: [
        {
          id: 'vid_1001008_html',
          domSrc: `${originVid}/v/html_wall.mp4`,
          hdUrl: `${originVid}/v/html_wall.mp4`,
          streamOnly: false
        }
      ],
      engagement: { reactions: 27, comments: 1, shares: 4 },
      comments: [
        {
          id: 'c_1001008_1',
          author: 'Error Checker',
          authorUrl: `${originFb}/error.checker`,
          timestamp: '1 hr',
          text: 'Testing 404 and HTML MIME checks.',
          depth: 0,
          replies: []
        }
      ]
    },
    // Batch 3 (9-12)
    {
      id: 'pfbid02xyz!@#mock1001009longid1234567890',
      permalink: `/groups/devthailand2026/permalink/pfbid02xyz!@#mock1001009longid1234567890/`,
      author: 'Pfbid Author',
      authorUrl: `${originFb}/pfbid.author`,
      timestampText: '10 November 2026 at 17:00',
      creationTimeUnix: 1794304800, // 2026-11-10T10:00:00Z
      text: 'Older post with pfbid special-char post_id and permalink for safeId truncation and date_range threshold.',
      images: [`${originImg}/v/img_09.jpg`],
      engagement: { reactions: 11, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '1001010',
      permalink: `/groups/devthailand2026/posts/1001010/`,
      author: 'Noop SeeMore Author',
      authorUrl: `${originFb}/noop.author`,
      timestampText: '5 November 2026 at 17:00',
      creationTimeUnix: 1793872800, // 2026-11-05T10:00:00Z
      text: 'Older post containing a stuck/noop See more button.',
      noopSeeMore: true,
      engagement: { reactions: 9, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '1001011',
      permalink: `/groups/devthailand2026/posts/1001011/`,
      author: 'Dual Video Author',
      authorUrl: `${originFb}/dual.video`,
      timestampText: '20 October 2026 at 17:00',
      creationTimeUnix: 1792490400, // 2026-10-20T10:00:00Z
      text: 'Older post containing both 1 progressive MP4 and 1 blob MSE-only video.',
      videos: [
        {
          id: 'vid_1001011_prog',
          domSrc: `blob:${originFb}/mock-dual-prog`,
          hdUrl: `${originVid}/v/sample_sd.mp4`,
          sdUrl: `${originVid}/v/sample_sd.mp4`,
          streamOnly: false
        },
        {
          id: 'vid_1001011_mse',
          domSrc: `blob:${originFb}/mock-dual-mse`,
          dashManifest: `${originVid}/v/stream.mpd`,
          streamOnly: true
        }
      ],
      engagement: { reactions: 15, comments: 0, shares: 1 },
      comments: []
    },
    {
      id: '1001012',
      permalink: `/groups/devthailand2026/posts/1001012/`,
      author: 'Long Text Author',
      authorUrl: `${originFb}/long.author`,
      timestampText: '1 October 2026 at 17:00',
      creationTimeUnix: 1790848800, // 2026-10-01T10:00:00Z
      text: long40k,
      engagement: { reactions: 5, comments: 0, shares: 0 },
      comments: []
    }
  ];

  const pagePosts = [
    {
      id: '2002001',
      permalink: `/TechPulseTH/posts/2002001/`,
      author: 'TechPulse Thailand',
      authorUrl: `${originFb}/TechPulseTH`,
      isPinned: true,
      pinnedLabel: 'ปักหมุดแล้ว',
      timestampText: '1 พฤษภาคม 2568 เวลา 10:00 น.',
      creationTimeUnix: 1746068400, // 2025-05-01T03:00:00Z
      text: 'ประกาศปักหมุด: ยินดีต้อนรับสู่เพจ TechPulse Thailand อัปเดตข่าวเทคโนโลยีทุกวัน',
      images: [`${originImg}/v/img_page_01.jpg`],
      engagement: { reactions: 950, comments: 1, shares: 120 },
      comments: [
        {
          id: 'c_2002001_1',
          author: 'ผู้ติดตามเพจ',
          authorUrl: `${originFb}/follower.1`,
          timestamp: '1 ปี',
          text: 'ติดตามตลอดเลยครับ',
          depth: 0,
          replies: []
        }
      ]
    },
    {
      id: '2002002',
      permalink: `/TechPulseTH/posts/2002002/`,
      author: 'TechPulse Thailand',
      authorUrl: `${originFb}/TechPulseTH`,
      timestampText: 'เมื่อสักครู่',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 30,
      truncatedPreview: 'เปิดตัวเครื่องมือ AI รุ่นใหม่ล่าสุดสำหรับนักพัฒนาไทย รองรับการทำงานออฟไลน์และ',
      seeMoreLabel: 'ดูเพิ่มเติม',
      fullText:
        'เปิดตัวเครื่องมือ AI รุ่นใหม่ล่าสุดสำหรับนักพัฒนาไทย รองรับการทำงานออฟไลน์และการประมวลผลภาษาไทยอย่างแม่นยำ อ่านรายละเอียดเพิ่มเติมที่ https://techpulse.example.com/ai',
      links: [{ label: 'https://techpulse.example.com/ai', href: 'https://techpulse.example.com/ai', hiddenBehindSeeMore: true }],
      album: {
        visibleCount: 4,
        plusLabel: '+1',
        nextAria: 'รูปภาพถัดไป',
        closeAria: 'ปิด',
        photos: [
          `${originImg}/v/page_album_01.jpg`,
          `${originImg}/v/page_album_02.jpg`,
          `${originImg}/v/page_album_03.jpg`,
          `${originImg}/v/page_album_04.jpg`,
          `${originImg}/v/page_album_05.jpg`
        ]
      },
      engagement: { reactions: 340, comments: 2, shares: 45 },
      comments: [
        {
          id: 'c_2002002_1',
          author: 'สมศักดิ์ ไอที',
          authorUrl: `${originFb}/somsak.it`,
          timestamp: '1 นาที',
          text: 'น่าสนใจมากครับ ขอลองใช้งานหน่อย',
          depth: 0,
          replies: []
        },
        {
          id: 'c_2002002_2',
          author: 'วิภา เดฟ',
          authorUrl: `${originFb}/wipa.dev`,
          timestamp: '1 นาที',
          text: 'ทดสอบคอมเมนต์ภาษาไทยพร้อมตอบกลับ',
          depth: 0,
          repliesButtonLabel: 'ดูการตอบกลับ 3 รายการ',
          replies: [
            {
              id: 'c_2002002_2_1',
              author: 'แอดมินเพจ',
              authorUrl: `${originFb}/TechPulseTH`,
              timestamp: 'เมื่อสักครู่',
              text: 'ขอบคุณที่สนใจครับ ลิงก์อยู่ในโพสต์เลย',
              depth: 1,
              replies: [
                {
                  id: 'c_2002002_2_1_1',
                  author: 'วิภา เดฟ',
                  authorUrl: `${originFb}/wipa.dev`,
                  timestamp: 'เมื่อสักครู่',
                  text: 'เห็นลิงก์แล้ว ขอบคุณค่ะ',
                  depth: 2,
                  replies: []
                }
              ]
            },
            {
              id: 'c_2002002_2_2',
              author: 'สมาชิกเพจ',
              authorUrl: `${originFb}/member.th`,
              timestamp: 'เมื่อสักครู่',
              text: 'รอรีวิวเลยครับ',
              depth: 1,
              replies: []
            }
          ]
        }
      ]
    },
    {
      id: '2002003',
      permalink: `/TechPulseTH/posts/2002003/`,
      author: 'TechPulse Thailand',
      authorUrl: `${originFb}/TechPulseTH`,
      timestampText: '15 นาที',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 15 * 60,
      text: 'คลิปทดสอบวิดีโอ HD บนเพจ TechPulse Thailand พร้อมคอมเมนต์ตอบกลับภาษาไทย',
      videos: [
        {
          id: 'vid_2002003',
          domSrc: `blob:${originFb}/mock-page-vid-2002003`,
          hdUrl: `${originVid}/v/sample_hd.mp4`,
          sdUrl: `${originVid}/v/sample_sd.mp4`,
          streamOnly: false
        }
      ],
      engagement: { reactions: 210, comments: 3, shares: 18 },
      comments: [
        {
          id: 'c_2002003_1',
          author: 'นัท วิดีโอ',
          authorUrl: `${originFb}/nat.video`,
          timestamp: '10 นาที',
          text: 'ภาพคมชัดมากครับ',
          depth: 0,
          repliesButtonLabel: 'ดูการตอบกลับ 3 รายการ',
          replies: [
            {
              id: 'c_2002003_1_1',
              author: 'TechPulse Admin',
              authorUrl: `${originFb}/TechPulseTH`,
              timestamp: '5 นาที',
              text: 'ถ่ายด้วย 4K แล้วแปลงเป็น HD ครับ',
              depth: 1,
              replies: []
            },
            {
              id: 'c_2002003_1_2',
              author: 'นัท วิดีโอ',
              authorUrl: `${originFb}/nat.video`,
              timestamp: '3 นาที',
              text: 'สุดยอดครับ',
              depth: 1,
              replies: []
            },
            {
              id: 'c_2002003_1_3',
              author: 'เพื่อนร่วมงาน',
              authorUrl: `${originFb}/coworker`,
              timestamp: '1 นาที',
              text: 'เสียงชัดเจนดีด้วย',
              depth: 1,
              replies: []
            }
          ]
        }
      ]
    },
    {
      id: '2002004',
      permalink: `/TechPulseTH/posts/2002004/`,
      author: 'TechPulse Thailand',
      authorUrl: `${originFb}/TechPulseTH`,
      timestampText: '2 ชม.',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 2 * 3600,
      text: 'สรุปฟีเจอร์ TypeScript และ WebAssembly ล่าสุดพร้อมภาพ PNG คมชัด',
      images: [`${originImg}/v/img_alpha.png`],
      engagement: { reactions: 150, comments: 0, shares: 12 },
      comments: []
    },
    // Batch 2 (5-8)
    {
      id: '2002005',
      permalink: `/TechPulseTH/posts/2002005/`,
      author: 'TechPulse Thailand',
      authorUrl: `${originFb}/TechPulseTH`,
      timestampText: 'เมื่อวานนี้ เวลา 09:15 น.',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 24 * 3600,
      text: 'ข่าวเมื่อวานนี้: สถิติการใช้อินเทอร์เน็ตความเร็วสูงในประเทศไทยเติบโตต่อเนื่อง',
      links: [{ label: 'https://techpulse.example.com/stats', href: 'https://techpulse.example.com/stats' }],
      engagement: { reactions: 88, comments: 0, shares: 7 },
      comments: []
    },
    {
      id: '2002006',
      permalink: `/TechPulseTH/posts/2002006/`,
      author: 'TechPulse Thailand',
      authorUrl: `${originFb}/TechPulseTH`,
      timestampText: '20 พฤศจิกายน 2569 เวลา 12:00 น.',
      creationTimeUnix: 1795150800, // 2026-11-20T05:00:00Z
      text: 'บทความวันที่ 20 พฤศจิกายน 2569: การออกแบบระบบคลาวด์ที่ทนทานต่อความผิดพลาด',
      images: [`${originImg}/v/img_page_06.jpg`],
      engagement: { reactions: 74, comments: 0, shares: 5 },
      comments: []
    },
    {
      id: '2002007',
      permalink: `/TechPulseTH/posts/2002007/`,
      author: 'TechPulse Thailand',
      authorUrl: `${originFb}/TechPulseTH`,
      timestampText: '15 พฤศจิกายน 2569 เวลา 16:45 น.',
      creationTimeUnix: 1794735900, // 2026-11-15T09:45:00Z
      text: 'ข่าววันที่ 15 พฤศจิกายน 2569: อัปเดตมาตรฐานความปลอดภัย WebAuthn และ Passkeys',
      engagement: { reactions: 62, comments: 0, shares: 3 },
      comments: []
    },
    {
      id: '2002008',
      permalink: `/TechPulseTH/posts/2002008/`,
      author: 'TechPulse Thailand',
      authorUrl: `${originFb}/TechPulseTH`,
      timestampText: '10 พฤศจิกายน 2569 เวลา 11:00 น.',
      creationTimeUnix: 1794283200, // 2026-11-10T04:00:00Z
      text: 'ข่าววันที่ 10 พฤศจิกายน 2569: รีวิวฮาร์ดแวร์สำหรับนักพัฒนาประจำเดือนพฤศจิกายน',
      images: [`${originImg}/v/img_page_08.jpg`],
      engagement: { reactions: 112, comments: 0, shares: 9 },
      comments: []
    }
  ];

  const profilePosts = [
    {
      id: '3003001',
      permalink: `/somchai.dev/posts/3003001/`,
      author: 'Somchai Dev',
      authorUrl: `${originFb}/somchai.dev`,
      timestampText: '26 พฤศจิกายน 2569 เวลา 09:00 น.',
      creationTimeUnix: 1795658400, // 2026-11-26T02:00:00Z
      text: 'Status update #1: Pure text post on personal profile without images or videos.',
      engagement: { reactions: 22, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '3003002',
      permalink: `/somchai.dev/posts/3003002/`,
      author: 'Somchai Dev',
      authorUrl: `${originFb}/somchai.dev`,
      timestampText: '25 พฤศจิกายน 2569 เวลา 18:00 น.',
      creationTimeUnix: 1795604400,
      text: 'Single PNG architecture screenshot on profile timeline.',
      images: [`${originImg}/v/img_alpha.png`],
      engagement: { reactions: 45, comments: 2, shares: 1 },
      comments: [
        {
          id: 'c_3003002_1',
          author: 'Friend A',
          authorUrl: `${originFb}/friend.a`,
          timestamp: '1d',
          text: 'Clean diagram!',
          depth: 0,
          replies: []
        },
        {
          id: 'c_3003002_2',
          author: 'Friend B',
          authorUrl: `${originFb}/friend.b`,
          timestamp: '20h',
          text: 'Nice colors.',
          depth: 0,
          replies: []
        }
      ]
    },
    {
      id: '3003003',
      permalink: `/somchai.dev/posts/3003003/`,
      author: 'Somchai Dev',
      authorUrl: `${originFb}/somchai.dev`,
      timestampText: '24 พฤศจิกายน 2569 เวลา 12:00 น.',
      creationTimeUnix: 1795496400,
      text: 'Weekend workshop album (+1 overlay, 5 photos total).',
      links: [{ label: 'https://somchai.dev/workshop', href: 'https://somchai.dev/workshop' }],
      album: {
        visibleCount: 4,
        plusLabel: '+1',
        nextAria: 'Next photo',
        closeAria: 'Close',
        photos: [
          `${originImg}/v/prof_album_01.jpg`,
          `${originImg}/v/prof_album_02.jpg`,
          `${originImg}/v/prof_album_03.jpg`,
          `${originImg}/v/prof_album_04.jpg`,
          `${originImg}/v/prof_album_05.jpg`
        ]
      },
      engagement: { reactions: 67, comments: 0, shares: 2 },
      comments: []
    },
    // Batch 2 (4-6)
    {
      id: '3003004',
      permalink: `/somchai.dev/posts/3003004/`,
      author: 'Somchai Dev',
      authorUrl: `${originFb}/somchai.dev`,
      timestampText: '22 พฤศจิกายน 2569 เวลา 15:00 น.',
      creationTimeUnix: 1795334400,
      text: 'Short coding clip exported with progressive MP4 URL.',
      videos: [
        {
          id: 'vid_3003004',
          domSrc: `blob:${originFb}/mock-prof-vid-3003004`,
          hdUrl: `${originVid}/v/sample_hd.mp4`,
          sdUrl: `${originVid}/v/sample_sd.mp4`,
          streamOnly: false
        }
      ],
      engagement: { reactions: 38, comments: 0, shares: 1 },
      comments: []
    },
    {
      id: '3003005',
      permalink: `/somchai.dev/posts/3003005/`,
      author: 'Somchai Dev',
      authorUrl: `${originFb}/somchai.dev`,
      timestampText: '20 พฤศจิกายน 2569 เวลา 11:00 น.',
      creationTimeUnix: 1795147200,
      text: 'Live stream replay served only as MSE blob without progressive MP4.',
      videos: [
        {
          id: 'vid_3003005',
          domSrc: `blob:${originFb}/mock-prof-mse-3003005`,
          dashManifest: `${originVid}/v/stream.mpd`,
          streamOnly: true
        }
      ],
      engagement: { reactions: 29, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '3003006',
      permalink: `/somchai.dev/posts/3003006/`,
      author: 'Somchai Dev',
      authorUrl: `${originFb}/somchai.dev`,
      timestampText: '18 พฤศจิกายน 2569 เวลา 08:30 น.',
      creationTimeUnix: 1794965400,
      text: 'Chronological Buddhist Era post from 18 November 2569.',
      engagement: { reactions: 14, comments: 0, shares: 0 },
      comments: []
    }
  ];

  const slownetPosts = [
    {
      id: '4004001',
      permalink: `/groups/slownet2026/posts/4004001/`,
      author: 'SlowNet Tester 1',
      authorUrl: `${originFb}/slow.1`,
      timestampText: '2 hrs',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 7200,
      text: 'SlowNet Batch 1 Post 1.',
      images: [`${originImg}/v/slow_01.jpg`],
      engagement: { reactions: 5, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '4004002',
      permalink: `/groups/slownet2026/posts/4004002/`,
      author: 'SlowNet Tester 2',
      authorUrl: `${originFb}/slow.2`,
      timestampText: '3 hrs',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 10800,
      text: 'SlowNet Batch 1 Post 2.',
      engagement: { reactions: 6, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '4004003',
      permalink: `/groups/slownet2026/posts/4004003/`,
      author: 'SlowNet Tester 3',
      authorUrl: `${originFb}/slow.3`,
      timestampText: '4 hrs',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 14400,
      text: 'SlowNet Batch 2 Post 3 arrived after 2200ms spinner.',
      images: [`${originImg}/v/slow_03.jpg`],
      engagement: { reactions: 7, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '4004004',
      permalink: `/groups/slownet2026/posts/4004004/`,
      author: 'SlowNet Tester 4',
      authorUrl: `${originFb}/slow.4`,
      timestampText: '5 hrs',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 18000,
      text: 'SlowNet Batch 2 Post 4 arrived after 2200ms spinner.',
      engagement: { reactions: 8, comments: 0, shares: 0 },
      comments: []
    }
  ];

  const bumpedPosts = [
    {
      id: '5005001',
      permalink: `/groups/bumpedgroup2026/posts/5005001/`,
      author: 'Bumped Group Admin',
      authorUrl: `${originFb}/bumped.admin`,
      isPinned: true,
      pinnedLabel: 'Pinned',
      timestampText: '1 May 2025 at 10:00',
      creationTimeUnix: 1746093600, // 2025-05-01
      text: 'Pinned old post from 2025.',
      engagement: { reactions: 50, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '5005002',
      permalink: `/groups/bumpedgroup2026/posts/5005002/`,
      author: 'Recent Author 1',
      authorUrl: `${originFb}/recent.1`,
      timestampText: '26 November 2026 at 10:00',
      creationTimeUnix: 1795687200, // 2026-11-26
      text: 'Recent post #1 inside target date range.',
      images: [`${originImg}/v/bump_01.jpg`],
      engagement: { reactions: 12, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '5005003',
      permalink: `/groups/bumpedgroup2026/posts/5005003/`,
      author: 'Recent Author 2',
      authorUrl: `${originFb}/recent.2`,
      timestampText: '25 November 2026 at 10:00',
      creationTimeUnix: 1795600800, // 2026-11-25
      text: 'Recent post #2 inside target date range.',
      engagement: { reactions: 14, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '5005004',
      permalink: `/groups/bumpedgroup2026/posts/5005004/`,
      author: 'Bumped Old Author',
      authorUrl: `${originFb}/bumped.old`,
      timestampText: '1 August 2026 at 10:00',
      creationTimeUnix: 1785578400, // 2026-08-01
      text: 'Single old bumped post in the middle of recent posts!',
      engagement: { reactions: 20, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '5005005',
      permalink: `/groups/bumpedgroup2026/posts/5005005/`,
      author: 'Recent Author 3',
      authorUrl: `${originFb}/recent.3`,
      timestampText: '24 November 2026 at 10:00',
      creationTimeUnix: 1795514400, // 2026-11-24
      text: 'Recent post #3 AFTER the single old bumped post!',
      images: [`${originImg}/v/bump_05.jpg`],
      engagement: { reactions: 16, comments: 0, shares: 0 },
      comments: []
    },
    // 4 consecutive older posts
    {
      id: '5005006',
      permalink: `/groups/bumpedgroup2026/posts/5005006/`,
      author: 'Old Author 1',
      authorUrl: `${originFb}/old.1`,
      timestampText: '1 September 2026 at 10:00',
      creationTimeUnix: 1788256800,
      text: 'Consecutive older post 1.',
      engagement: { reactions: 2, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '5005007',
      permalink: `/groups/bumpedgroup2026/posts/5005007/`,
      author: 'Old Author 2',
      authorUrl: `${originFb}/old.2`,
      timestampText: '28 August 2026 at 10:00',
      creationTimeUnix: 1787911200,
      text: 'Consecutive older post 2.',
      engagement: { reactions: 2, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '5005008',
      permalink: `/groups/bumpedgroup2026/posts/5005008/`,
      author: 'Old Author 3',
      authorUrl: `${originFb}/old.3`,
      timestampText: '20 August 2026 at 10:00',
      creationTimeUnix: 1787220000,
      text: 'Consecutive older post 3.',
      engagement: { reactions: 2, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '5005009',
      permalink: `/groups/bumpedgroup2026/posts/5005009/`,
      author: 'Old Author 4',
      authorUrl: `${originFb}/old.4`,
      timestampText: '15 August 2026 at 10:00',
      creationTimeUnix: 1786788000,
      text: 'Consecutive older post 4.',
      engagement: { reactions: 2, comments: 0, shares: 0 },
      comments: []
    }
  ];

  const stuckPosts = slownetPosts.slice(0, 2);
  const shortPosts = [
    {
      id: '6006001',
      permalink: `/groups/shortpage2026/posts/6006001/`,
      author: 'Short Feed Author 1',
      authorUrl: `${originFb}/short.1`,
      timestampText: '1 hr',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 3600,
      text: 'Short post 1 (page shorter than viewport).',
      engagement: { reactions: 3, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '6006002',
      permalink: `/groups/shortpage2026/posts/6006002/`,
      author: 'Short Feed Author 2',
      authorUrl: `${originFb}/short.2`,
      timestampText: '2 hrs',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 7200,
      text: 'Short post 2 (no scrollbar).',
      engagement: { reactions: 4, comments: 0, shares: 0 },
      comments: []
    }
  ];

  const noEndBannerPosts = [
    {
      id: '7007001',
      permalink: `/groups/noendbanner2026/posts/7007001/`,
      author: 'NoBanner 1',
      authorUrl: `${originFb}/nobanner.1`,
      timestampText: '1 hr',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 3600,
      text: 'No end banner post 1.',
      engagement: { reactions: 1, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '7007002',
      permalink: `/groups/noendbanner2026/posts/7007002/`,
      author: 'NoBanner 2',
      authorUrl: `${originFb}/nobanner.2`,
      timestampText: '2 hrs',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 7200,
      text: 'No end banner post 2.',
      engagement: { reactions: 2, comments: 0, shares: 0 },
      comments: []
    },
    {
      id: '7007003',
      permalink: `/groups/noendbanner2026/posts/7007003/`,
      author: 'NoBanner 3',
      authorUrl: `${originFb}/nobanner.3`,
      timestampText: '3 hrs',
      creationTimeUnix: Math.floor(Date.now() / 1000) - 10800,
      text: 'No end banner post 3.',
      engagement: { reactions: 3, comments: 0, shares: 0 },
      comments: []
    }
  ];

  return {
    '/groups/devthailand2026/': {
      contextType: 'group',
      title: 'Dev Thailand 2026 | Facebook',
      heading: 'Dev Thailand 2026',
      subHeader: 'Public group · 48.2K members',
      useRoleFeed: true,
      batchSize: 4,
      batchDelayMs: 120,
      enableVirtualization: true,
      endBannerText: 'End of results',
      posts: groupPosts
    },
    '/TechPulseTH/': {
      contextType: 'page',
      title: 'TechPulse Thailand | Facebook',
      heading: 'TechPulse Thailand',
      subHeader: 'Page · Technology · 120K followers',
      pageletHeader: 'PageHeader',
      useRoleFeed: true,
      batchSize: 4,
      batchDelayMs: 120,
      enableVirtualization: true,
      endBannerText: 'End of results',
      posts: pagePosts
    },
    '/profile.php': {
      contextType: 'profile',
      title: 'Somchai Dev | Facebook',
      heading: 'Somchai Dev',
      subHeader: 'Software Engineer · Bangkok',
      profileActions: true,
      useRoleFeed: true,
      batchSize: 3,
      batchDelayMs: 120,
      enableVirtualization: true,
      endBannerText: 'End of results',
      posts: profilePosts
    },
    '/somchai.dev': {
      contextType: 'profile',
      title: 'Somchai Dev | Facebook',
      heading: 'Somchai Dev',
      subHeader: 'Software Engineer · Bangkok',
      profileActions: true,
      useRoleFeed: false, // Intentionally omits [role="feed"] to test ProfileTimeline fallback
      batchSize: 3,
      batchDelayMs: 120,
      enableVirtualization: true,
      endBannerText: 'End of results',
      posts: profilePosts
    },
    '/groups/emptygroup2026/': {
      contextType: 'group',
      title: 'Empty Group 2026 | Facebook',
      heading: 'Empty Group 2026',
      subHeader: 'Public group · 1 member',
      useRoleFeed: true,
      batchSize: 4,
      batchDelayMs: 0,
      enableVirtualization: false,
      emptyText: 'No posts in this group',
      endBannerText: 'End of results',
      posts: []
    },
    '/groups/slownet2026/': {
      contextType: 'group',
      title: 'SlowNet Group 2026 | Facebook',
      heading: 'SlowNet Group 2026',
      subHeader: 'Public group · 500 members',
      useRoleFeed: true,
      batchSize: 2,
      batchDelayMs: 2200, // 2200ms progressbar delay
      enableVirtualization: false,
      endBannerText: 'End of results',
      posts: slownetPosts
    },
    '/groups/bumpedgroup2026/': {
      contextType: 'group',
      title: 'Bumped Group 2026 | Facebook',
      heading: 'Bumped Group 2026',
      subHeader: 'Public group · 1.2K members',
      useRoleFeed: true,
      batchSize: 5,
      batchDelayMs: 100,
      enableVirtualization: false,
      endBannerText: 'End of results',
      posts: bumpedPosts
    },
    '/groups/stuckspinner2026/': {
      contextType: 'group',
      title: 'Stuck Spinner Group | Facebook',
      heading: 'Stuck Spinner Group',
      subHeader: 'Public group · 10 members',
      useRoleFeed: true,
      batchSize: 2,
      batchDelayMs: 120,
      infiniteSpinner: true,
      enableVirtualization: false,
      posts: stuckPosts
    },
    '/groups/shortpage2026/': {
      contextType: 'group',
      title: 'Short Page Group | Facebook',
      heading: 'Short Page Group',
      subHeader: 'Public group · 2 members',
      useRoleFeed: true,
      batchSize: 2,
      batchDelayMs: 0,
      shortLayout: true,
      enableVirtualization: false,
      endBannerText: 'End of results',
      posts: shortPosts
    },
    '/groups/noendbanner2026/': {
      contextType: 'group',
      title: 'No End Banner Group | Facebook',
      heading: 'No End Banner Group',
      subHeader: 'Public group · 3 members',
      useRoleFeed: true,
      batchSize: 3,
      batchDelayMs: 0,
      enableVirtualization: false,
      endBannerText: '', // intentionally absent
      posts: noEndBannerPosts
    }
  };
}

export function renderFixtureHtml(routeCfg) {
  const safeDataJson = JSON.stringify(routeCfg).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(routeCfg.title)}</title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f0f2f5; color: #050505; }
    header.fb-top { position: sticky; top: 0; z-index: 10; background: #ffffff; border-bottom: 1px solid #dddfe2; padding: 10px 20px; display: flex; align-items: center; gap: 16px; }
    main[role="main"] { max-width: 720px; margin: 16px auto; padding: 0 12px 120px; }
    .header-card { background: #fff; border-radius: 8px; padding: 16px; margin-bottom: 16px; box-shadow: 0 1px 2px rgba(0,0,0,0.1); }
    .header-card h1 { margin: 0 0 6px; font-size: 22px; }
    .sub-meta { color: #65676b; font-size: 14px; }
    .post-card { background: #fff; border-radius: 8px; padding: 16px; margin-bottom: 18px; box-shadow: 0 1px 2px rgba(0,0,0,0.1); ${routeCfg.shortLayout ? '' : 'min-height: 460px;'} }
    .post-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
    .author-row { display: flex; align-items: center; gap: 10px; }
    .avatar { width: 40px; height: 40px; border-radius: 50%; object-fit: cover; }
    .pinned-badge { display: inline-block; background: #e7f3ff; color: #1877f2; font-size: 12px; font-weight: 600; padding: 2px 8px; border-radius: 4px; margin-left: 8px; }
    .timestamp-link { color: #65676b; font-size: 13px; text-decoration: none; position: relative; }
    .post-body { font-size: 15px; line-height: 1.45; margin-bottom: 12px; white-space: pre-wrap; word-break: break-word; }
    .see-more-btn { display: inline-block; color: #65676b; font-weight: 600; cursor: pointer; margin-left: 4px; }
    .media-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4px; margin-bottom: 12px; }
    .media-grid.single { grid-template-columns: 1fr; }
    .media-tile { position: relative; cursor: pointer; overflow: hidden; border-radius: 6px; background: #e4e6eb; }
    .media-tile img { width: 100%; max-height: 280px; object-fit: cover; display: block; }
    .plus-overlay { position: absolute; inset: 0; background: rgba(0,0,0,0.55); color: #fff; font-size: 28px; font-weight: 700; display: flex; align-items: center; justify-content: center; }
    .video-box { position: relative; background: #000; border-radius: 6px; overflow: hidden; margin-bottom: 12px; }
    .video-box video { width: 100%; max-height: 300px; display: block; }
    .engagement-bar { display: flex; justify-content: space-between; font-size: 13px; color: #65676b; padding: 8px 0; border-top: 1px solid #ced0d4; border-bottom: 1px solid #ced0d4; margin-bottom: 10px; }
    .comments-section { margin-top: 8px; }
    .sort-trigger { display: inline-block; font-size: 13px; font-weight: 600; color: #65676b; cursor: pointer; margin-bottom: 8px; padding: 4px 8px; border-radius: 4px; background: #f0f2f5; }
    .sort-menu { background: #fff; border: 1px solid #ced0d4; border-radius: 6px; padding: 4px; margin-bottom: 8px; width: 180px; box-shadow: 0 2px 8px rgba(0,0,0,0.15); }
    .sort-option { padding: 6px 10px; cursor: pointer; border-radius: 4px; font-size: 13px; }
    .sort-option:hover { background: #f0f2f5; }
    .comment-item { background: #f0f2f5; border-radius: 12px; padding: 8px 12px; margin-bottom: 8px; }
    .comment-reply { margin-left: 28px; margin-top: 6px; border-left: 2px solid #ccd0d5; padding-left: 10px; }
    .comment-btn { color: #65676b; font-size: 13px; font-weight: 600; cursor: pointer; margin: 4px 0 8px; display: inline-block; }
    .progressbar-box { text-align: center; padding: 20px; color: #65676b; font-weight: 600; }
    .end-banner { text-align: center; padding: 24px; color: #65676b; font-weight: 600; background: #fff; border-radius: 8px; margin-top: 12px; }
    .lightbox-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,0.88); z-index: 9999; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #fff; }
    .lightbox-img { max-width: 80vw; max-height: 75vh; border-radius: 4px; }
    .lightbox-controls { display: flex; gap: 16px; margin-top: 14px; align-items: center; }
    .lightbox-btn { background: rgba(255,255,255,0.2); color: #fff; border: none; padding: 8px 16px; border-radius: 6px; cursor: pointer; font-size: 14px; }
    [role="tooltip"] { position: absolute; top: 100%; left: 0; background: #1c1e21; color: #fff; font-size: 12px; padding: 4px 8px; border-radius: 4px; white-space: nowrap; z-index: 20; }
    .shared-post-box { border: 1px solid #ced0d4; border-radius: 8px; padding: 12px; margin-bottom: 12px; background: #fafafa; }
  </style>
</head>
<body>
  <header class="fb-top" role="banner">
    <strong aria-label="Facebook">Facebook</strong>
    <span class="sub-meta">Mock Opaque-Box Environment</span>
  </header>
  <main role="main">
    <div class="header-card" ${routeCfg.pageletHeader ? `data-pagelet="${routeCfg.pageletHeader}"` : ''}>
      <h1>${escapeHtml(routeCfg.heading)}</h1>
      <div class="sub-meta">${escapeHtml(routeCfg.subHeader)}</div>
      ${routeCfg.profileActions ? `<div data-pagelet="ProfileActions" style="margin-top:8px;"><button type="button">Add friend</button> <button type="button">Message</button></div>` : ''}
    </div>

    ${
      routeCfg.useRoleFeed
        ? `<div role="feed" aria-label="${routeCfg.contextType === 'group' ? 'Group feed' : 'Feed'}" id="feed-container"></div>`
        : `<div data-pagelet="ProfileTimeline" id="feed-container"></div>`
    }
    <div id="feed-status"></div>
  </main>

  <script>
    (function () {
      const ROUTE = ${safeDataJson};
      const feedContainer = document.getElementById('feed-container');
      const feedStatus = document.getElementById('feed-status');
      let loadedCount = 0;
      let isLoadingBatch = false;
      let feedFinished = false;
      let currentLightbox = null;
      const recycledHeights = new Map();
      const postStates = new Map();

      // Issue initial GraphQL Relay fetch so MAIN world hook observes real network traffic
      function sendGraphqlBatch(postsSlice) {
        const edges = postsSlice.map((p) => {
          const mediaAttach = (p.videos || []).map((v) => ({
            media: {
              __typename: 'Video',
              id: v.id,
              browser_native_hd_url: v.hdUrl || null,
              browser_native_sd_url: v.sdUrl || null,
              playable_url: v.sdUrl || v.hdUrl || null,
              playable_url_quality_hd: v.hdUrl || null,
              dash_manifest: v.dashManifest || null,
              is_live_stream: false
            }
          }));
          return {
            node: {
              __typename: 'Story',
              id: p.id,
              post_id: p.id,
              feedback: { id: 'fb_' + p.id },
              url: window.location.origin + p.permalink,
              permalink_url: window.location.origin + p.permalink,
              creation_time: p.creationTimeUnix,
              attachments: mediaAttach
            }
          };
        });
        fetch('/api/graphql/', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            doc_id: 'MockTimelineFeedUnitsQuery',
            variables: { count: postsSlice.length },
            mockPayload: {
              data: {
                node: {
                  timeline_feed_units: { edges }
                }
              }
            }
          })
        }).catch(() => {});
      }

      function createCommentNode(cmt, state) {
        const wrap = document.createElement('div');
        wrap.className = cmt.depth > 0 ? 'comment-item comment-reply' : 'comment-item';
        wrap.setAttribute('role', 'article');
        wrap.setAttribute('aria-label', (cmt.depth > 0 ? 'Reply by ' : 'Comment by ') + cmt.author);
        wrap.dataset.commentId = cmt.id;
        wrap.dataset.depth = String(cmt.depth);

        const head = document.createElement('div');
        const aLink = document.createElement('a');
        aLink.href = cmt.authorUrl;
        aLink.textContent = cmt.author;
        aLink.style.fontWeight = '600';
        aLink.style.marginRight = '8px';
        head.appendChild(aLink);

        const ts = document.createElement('span');
        ts.className = 'sub-meta';
        ts.textContent = cmt.timestamp;
        head.appendChild(ts);
        wrap.appendChild(head);

        const body = document.createElement('div');
        body.style.marginTop = '4px';
        if (cmt.truncatedPreview && !state.expandedComments.has(cmt.id)) {
          const span = document.createElement('span');
          span.textContent = cmt.truncatedPreview + '… ';
          body.appendChild(span);

          const btn = document.createElement('div');
          btn.setAttribute('role', 'button');
          btn.tabIndex = 0;
          btn.className = 'see-more-btn';
          btn.textContent = cmt.seeMoreLabel || 'ดูเพิ่มเติม';
          btn.addEventListener('click', () => {
            state.expandedComments.add(cmt.id);
            body.textContent = cmt.text;
          });
          body.appendChild(btn);
        } else {
          body.textContent = cmt.text;
        }
        wrap.appendChild(body);

        if (cmt.links && cmt.links.length) {
          const linkDiv = document.createElement('div');
          for (const l of cmt.links) {
            const la = document.createElement('a');
            la.href = l.href;
            la.textContent = l.label;
            la.target = '_blank';
            linkDiv.appendChild(la);
          }
          wrap.appendChild(linkDiv);
        }

        if (cmt.images && cmt.images.length) {
          for (const src of cmt.images) {
            const img = document.createElement('img');
            img.src = src;
            img.alt = 'Comment attachment';
            img.style.maxWidth = '180px';
            img.style.borderRadius = '6px';
            img.style.marginTop = '6px';
            wrap.appendChild(img);
          }
        }

        if (cmt.replies && cmt.replies.length) {
          if (state.expandedReplies.has(cmt.id)) {
            for (const r of cmt.replies) {
              const rNode = createCommentNode(r, state);
              wrap.appendChild(rNode);
              if (r.replies && r.replies.length) {
                for (const r2 of r.replies) {
                  wrap.appendChild(createCommentNode(r2, state));
                }
              }
            }
          } else {
            const rBtn = document.createElement('div');
            rBtn.setAttribute('role', 'button');
            rBtn.tabIndex = 0;
            rBtn.className = 'comment-btn';
            rBtn.textContent = cmt.repliesButtonLabel || ('View ' + cmt.replies.length + ' replies');
            rBtn.addEventListener('click', () => {
              state.expandedReplies.add(cmt.id);
              const parentEl = wrap.parentElement;
              const fresh = createCommentNode(cmt, state);
              parentEl.replaceChild(fresh, wrap);
            });
            wrap.appendChild(rBtn);
          }
        }

        return wrap;
      }

      function openLightbox(album, startIndex) {
        if (currentLightbox) currentLightbox.remove();
        const savedScrollY = window.scrollY;
        let idx = startIndex || 0;

        const overlay = document.createElement('div');
        overlay.className = 'lightbox-backdrop';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', 'Photo viewer');

        const img = document.createElement('img');
        img.className = 'lightbox-img';

        const counter = document.createElement('span');

        const controls = document.createElement('div');
        controls.className = 'lightbox-controls';

        const prevBtn = document.createElement('button');
        prevBtn.type = 'button';
        prevBtn.className = 'lightbox-btn';
        prevBtn.setAttribute('aria-label', album.nextAria === 'รูปภาพถัดไป' ? 'รูปภาพก่อนหน้า' : 'Previous photo');
        prevBtn.textContent = 'Prev';

        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'lightbox-btn';
        nextBtn.setAttribute('aria-label', album.nextAria || 'Next photo');
        nextBtn.textContent = album.nextAria || 'Next photo';

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'lightbox-btn';
        closeBtn.setAttribute('aria-label', album.closeAria || 'Close');
        closeBtn.textContent = album.closeAria || 'Close';

        function sync() {
          img.src = album.photos[idx];
          img.alt = 'Photo ' + (idx + 1) + ' of ' + album.photos.length;
          counter.textContent = (idx + 1) + ' / ' + album.photos.length;
        }

        function closeModal() {
          document.removeEventListener('keydown', onKey);
          overlay.remove();
          currentLightbox = null;
          window.scrollTo(0, savedScrollY);
        }

        function onKey(e) {
          if (e.key === 'Escape') closeModal();
          if (e.key === 'ArrowRight') {
            idx = (idx + 1) % album.photos.length;
            sync();
          }
          if (e.key === 'ArrowLeft') {
            idx = (idx - 1 + album.photos.length) % album.photos.length;
            sync();
          }
        }

        nextBtn.addEventListener('click', () => {
          idx = (idx + 1) % album.photos.length;
          sync();
        });
        prevBtn.addEventListener('click', () => {
          idx = (idx - 1 + album.photos.length) % album.photos.length;
          sync();
        });
        closeBtn.addEventListener('click', closeModal);
        document.addEventListener('keydown', onKey);

        controls.appendChild(prevBtn);
        controls.appendChild(counter);
        controls.appendChild(nextBtn);
        controls.appendChild(closeBtn);
        overlay.appendChild(img);
        overlay.appendChild(controls);
        document.body.appendChild(overlay);
        currentLightbox = overlay;
        sync();
      }

      function renderPostElement(p) {
        if (!postStates.has(p.id)) {
          postStates.set(p.id, {
            expandedBody: false,
            sortMode: p.sortOptions ? p.sortOptions[0] : 'All comments',
            visibleComments: p.initialVisibleComments || (p.comments ? p.comments.length : 0),
            expandedComments: new Set(),
            expandedReplies: new Set(),
            sortMenuOpen: false
          });
        }
        const state = postStates.get(p.id);

        const article = document.createElement('div');
        article.className = 'post-card';
        article.setAttribute('role', 'article');
        article.dataset.postId = p.id;

        // Header
        const header = document.createElement('div');
        header.className = 'post-header';

        const authorRow = document.createElement('div');
        authorRow.className = 'author-row';

        const avatar = document.createElement('img');
        avatar.className = 'avatar';
        avatar.src = (p.noiseAssets && p.noiseAssets[0]) || (window.location.origin.replace('www.facebook.com', 'scontent.fbcdn.net') + '/t39.30808-1/p50x50/avatar.jpg');
        avatar.alt = p.author + ' avatar';
        authorRow.appendChild(avatar);

        const authorMeta = document.createElement('div');
        const authorStrong = document.createElement('strong');
        const authorA = document.createElement('a');
        authorA.href = p.authorUrl;
        authorA.textContent = p.author;
        authorStrong.appendChild(authorA);
        authorMeta.appendChild(authorStrong);

        if (p.isPinned) {
          const badge = document.createElement('span');
          badge.className = 'pinned-badge';
          badge.textContent = p.pinnedLabel || 'Pinned';
          authorMeta.appendChild(badge);
        }

        const tsWrap = document.createElement('div');
        const tsA = document.createElement('a');
        tsA.className = 'timestamp-link';
        tsA.textContent = p.timestampText;
        if (p.hoverPermalink) {
          tsA.href = '#';
          const revealPermalink = () => {
            tsA.href = p.permalink;
            if (!tsWrap.querySelector('[role="tooltip"]')) {
              const tip = document.createElement('div');
              tip.setAttribute('role', 'tooltip');
              tip.textContent = p.timestampText + ' (' + p.permalink + ')';
              tsWrap.appendChild(tip);
            }
          };
          tsA.addEventListener('mouseover', revealPermalink);
          tsA.addEventListener('focus', revealPermalink);
        } else {
          tsA.href = p.permalink;
        }
        tsWrap.appendChild(tsA);
        authorMeta.appendChild(tsWrap);

        authorRow.appendChild(authorMeta);
        header.appendChild(authorRow);
        article.appendChild(header);

        // Body
        const body = document.createElement('div');
        body.className = 'post-body';
        body.setAttribute('data-ad-preview', 'message');

        function populateExpandedBody() {
          body.textContent = '';
          const pText = document.createElement('span');
          pText.textContent = p.fullText || p.text;
          body.appendChild(pText);

          if (p.links && p.links.length) {
            const linksBox = document.createElement('div');
            linksBox.style.marginTop = '6px';
            for (const l of p.links) {
              const a = document.createElement('a');
              a.href = l.href;
              a.textContent = l.label;
              a.style.display = 'inline-block';
              a.style.marginRight = '12px';
              linksBox.appendChild(a);
            }
            body.appendChild(linksBox);
          }
        }

        if (p.truncatedPreview && !state.expandedBody) {
          const span = document.createElement('span');
          span.textContent = p.truncatedPreview + '... ';
          body.appendChild(span);

          const btn = document.createElement('div');
          btn.setAttribute('role', 'button');
          btn.tabIndex = 0;
          btn.className = 'see-more-btn';
          btn.textContent = p.seeMoreLabel || 'See more';
          btn.addEventListener('click', () => {
            state.expandedBody = true;
            populateExpandedBody();
          });
          body.appendChild(btn);
        } else {
          populateExpandedBody();
        }

        if (p.noopSeeMore) {
          const noopBtn = document.createElement('div');
          noopBtn.setAttribute('role', 'button');
          noopBtn.tabIndex = 0;
          noopBtn.className = 'see-more-btn';
          noopBtn.textContent = 'See more';
          // Deliberately performs zero DOM mutation
          body.appendChild(noopBtn);
        }

        if (p.codeBlockWithFakeSeeMore) {
          const codeDiv = document.createElement('div');
          codeDiv.innerHTML = p.codeBlockWithFakeSeeMore;
          body.appendChild(codeDiv);
        }

        if (p.noiseAssets && p.noiseAssets.length > 1) {
          const noiseRow = document.createElement('div');
          for (let i = 1; i < p.noiseAssets.length; i++) {
            const nImg = document.createElement('img');
            nImg.src = p.noiseAssets[i];
            nImg.width = 16;
            nImg.height = 16;
            nImg.alt = 'icon';
            noiseRow.appendChild(nImg);
          }
          body.appendChild(noiseRow);
        }

        article.appendChild(body);

        // Shared Post (nested article inside outer post)
        if (p.sharedPost) {
          const shared = document.createElement('div');
          shared.className = 'shared-post-box';
          shared.setAttribute('role', 'article');
          shared.setAttribute('aria-label', 'Shared post');
          const sa = document.createElement('strong');
          sa.textContent = p.sharedPost.author;
          const st = document.createElement('div');
          st.textContent = p.sharedPost.text;
          shared.appendChild(sa);
          shared.appendChild(st);
          article.appendChild(shared);
        }

        // Single/Multi Images
        if (p.images && p.images.length) {
          const grid = document.createElement('div');
          grid.className = p.images.length === 1 ? 'media-grid single' : 'media-grid';
          for (const src of p.images) {
            const tile = document.createElement('div');
            tile.className = 'media-tile';
            const img = document.createElement('img');
            img.src = src;
            img.alt = 'Post photo';
            tile.appendChild(img);
            grid.appendChild(tile);
          }
          article.appendChild(grid);
        }

        // Album (+N)
        if (p.album) {
          const grid = document.createElement('div');
          grid.className = 'media-grid';
          const vis = Math.min(p.album.visibleCount, p.album.photos.length);
          for (let i = 0; i < vis; i++) {
            const tile = document.createElement('div');
            tile.className = 'media-tile';
            tile.setAttribute('role', 'button');
            tile.tabIndex = 0;
            tile.setAttribute('aria-label', 'Open photo ' + (i + 1) + ' of ' + p.album.photos.length);
            const img = document.createElement('img');
            img.src = p.album.photos[i];
            img.alt = 'Album photo ' + (i + 1);
            tile.appendChild(img);

            if (i === vis - 1 && p.album.photos.length > vis) {
              const plus = document.createElement('div');
              plus.className = 'plus-overlay';
              plus.textContent = p.album.plusLabel || ('+' + (p.album.photos.length - vis));
              tile.appendChild(plus);
            }
            tile.addEventListener('click', () => openLightbox(p.album, i));
            grid.appendChild(tile);
          }
          article.appendChild(grid);
        }

        // Videos
        if (p.videos && p.videos.length) {
          for (const v of p.videos) {
            const vBox = document.createElement('div');
            vBox.className = 'video-box';
            // Attach React-like __reactProps$mock for MAIN world hook discovery
            vBox['__reactProps$mock'] = {
              videoId: v.id,
              story: {
                id: p.id,
                creation_time: p.creationTimeUnix,
                url: window.location.origin + p.permalink
              },
              videoData: {
                id: v.id,
                browser_native_hd_url: v.hdUrl || null,
                browser_native_sd_url: v.sdUrl || null,
                playable_url: v.sdUrl || v.hdUrl || null,
                playable_url_quality_hd: v.hdUrl || null,
                dash_manifest: v.dashManifest || null,
                is_live_stream: false
              }
            };
            const vidEl = document.createElement('video');
            vidEl.controls = true;
            vidEl.src = v.domSrc;
            if (v.poster) vidEl.poster = v.poster;
            vBox.appendChild(vidEl);
            article.appendChild(vBox);

            // Also fire GraphQL video_story fetch
            fetch('/api/graphql/', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                doc_id: 'MockVideoStoryQuery',
                variables: { videoId: v.id, postId: p.id },
                mockPayload: {
                  data: {
                    video_story: {
                      id: p.id,
                      url: window.location.origin + p.permalink,
                      creation_time: p.creationTimeUnix,
                      attachments: [
                        {
                          media: {
                            __typename: 'Video',
                            id: v.id,
                            browser_native_hd_url: v.hdUrl || null,
                            browser_native_sd_url: v.sdUrl || null,
                            playable_url: v.sdUrl || v.hdUrl || null,
                            playable_url_quality_hd: v.hdUrl || null,
                            dash_manifest: v.dashManifest || null,
                            is_live_stream: false
                          }
                        }
                      ]
                    }
                  }
                }
              })
            }).catch(() => {});
          }
        }

        // Engagement Bar
        const eng = document.createElement('div');
        eng.className = 'engagement-bar';
        const reactSpan = document.createElement('span');
        reactSpan.textContent = (p.engagement?.reactions ?? 0) + ' reactions';
        const rightSpan = document.createElement('span');
        rightSpan.textContent = (p.engagement?.comments ?? 0) + ' comments · ' + (p.engagement?.shares ?? 0) + ' shares';
        eng.appendChild(reactSpan);
        eng.appendChild(rightSpan);
        article.appendChild(eng);

        // Comments Section
        if (p.comments && p.comments.length) {
          const cmtSection = document.createElement('div');
          cmtSection.className = 'comments-section';

          function renderCommentsArea() {
            cmtSection.innerHTML = '';

            if (p.sortOptions && p.sortOptions.length) {
              const sortTrigger = document.createElement('div');
              sortTrigger.className = 'sort-trigger';
              sortTrigger.setAttribute('role', 'button');
              sortTrigger.setAttribute('aria-haspopup', 'menu');
              sortTrigger.tabIndex = 0;
              sortTrigger.textContent = state.sortMode;
              sortTrigger.addEventListener('click', () => {
                state.sortMenuOpen = !state.sortMenuOpen;
                renderCommentsArea();
              });
              cmtSection.appendChild(sortTrigger);

              if (state.sortMenuOpen) {
                const menu = document.createElement('div');
                menu.className = 'sort-menu';
                menu.setAttribute('role', 'menu');
                for (const opt of p.sortOptions) {
                  const optEl = document.createElement('div');
                  optEl.className = 'sort-option';
                  optEl.setAttribute('role', 'menuitem');
                  optEl.tabIndex = 0;
                  optEl.textContent = opt;
                  optEl.addEventListener('click', () => {
                    state.sortMode = opt;
                    state.sortMenuOpen = false;
                    if (opt === 'All comments') {
                      state.visibleComments = Math.max(state.visibleComments, Math.min(5, p.comments.length));
                      fetch('/api/graphql/', {
                        method: 'POST',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify({
                          doc_id: 'MockCommentsSortQuery',
                          variables: { postId: p.id, sort: 'ALL_COMMENTS' },
                          mockPayload: { data: { feedback: { id: 'fb_' + p.id, total_count: p.comments.length } } }
                        })
                      }).catch(() => {});
                    }
                    renderCommentsArea();
                  });
                  menu.appendChild(optEl);
                }
                cmtSection.appendChild(menu);
              }
            }

            const countToShow = Math.min(state.visibleComments, p.comments.length);
            for (let i = 0; i < countToShow; i++) {
              cmtSection.appendChild(createCommentNode(p.comments[i], state));
            }

            if (countToShow < p.comments.length && (state.sortMode === 'All comments' || !p.sortOptions || p.comments.length > 20)) {
              const moreBtn = document.createElement('div');
              moreBtn.className = 'comment-btn';
              moreBtn.setAttribute('role', 'button');
              moreBtn.tabIndex = 0;
              moreBtn.textContent = 'View more comments';
              moreBtn.addEventListener('click', () => {
                state.visibleComments = Math.min(p.comments.length, state.visibleComments + (p.pageSizeComments || 20));
                renderCommentsArea();
              });
              cmtSection.appendChild(moreBtn);
            }
          }

          renderCommentsArea();
          article.appendChild(cmtSection);
        }

        return article;
      }

      function renderEndState() {
        feedStatus.innerHTML = '';
        if (ROUTE.infiniteSpinner) {
          const bar = document.createElement('div');
          bar.className = 'progressbar-box';
          bar.setAttribute('role', 'progressbar');
          bar.setAttribute('aria-busy', 'true');
          bar.textContent = 'Loading more posts...';
          feedStatus.appendChild(bar);
          return;
        }
        if (ROUTE.emptyText) {
          const emp = document.createElement('div');
          emp.className = 'end-banner';
          emp.textContent = ROUTE.emptyText;
          feedStatus.appendChild(emp);
        }
        if (ROUTE.endBannerText) {
          const end = document.createElement('div');
          end.className = 'end-banner';
          end.dataset.testid = 'end-of-feed';
          end.textContent = ROUTE.endBannerText;
          feedStatus.appendChild(end);
        }
        feedFinished = true;
      }

      function loadNextBatch() {
        if (isLoadingBatch || feedFinished) return;
        if (loadedCount >= ROUTE.posts.length) {
          renderEndState();
          return;
        }
        isLoadingBatch = true;
        const delay = loadedCount === 0 ? 0 : (ROUTE.batchDelayMs || 0);

        if (delay > 200) {
          feedStatus.innerHTML = '<div class="progressbar-box" role="progressbar" aria-busy="true">Loading posts...</div>';
        }

        const commitBatch = () => {
          feedStatus.innerHTML = '';
          const slice = ROUTE.posts.slice(loadedCount, loadedCount + (ROUTE.batchSize || 4));
          for (const p of slice) {
            const slot = document.createElement('div');
            slot.className = 'post-slot';
            slot.dataset.postId = p.id;
            slot.appendChild(renderPostElement(p));
            feedContainer.appendChild(slot);
          }
          sendGraphqlBatch(slice);
          loadedCount += slice.length;
          isLoadingBatch = false;

          if (loadedCount >= ROUTE.posts.length) {
            renderEndState();
          }
        };

        if (delay > 0) {
          setTimeout(commitBatch, delay);
        } else {
          commitBatch();
        }
      }

      function applyVirtualization() {
        if (!ROUTE.enableVirtualization) return;
        const slots = Array.from(feedContainer.children);
        const scrollY = window.scrollY;
        for (const slot of slots) {
          const pid = slot.dataset.postId;
          const postData = ROUTE.posts.find((x) => x.id === pid);
          if (!postData) continue;

          const rect = slot.getBoundingClientRect();
          const absBottom = rect.bottom + scrollY;
          const isFarAbove = absBottom < scrollY - 1600;
          const hasArticle = Boolean(slot.querySelector('[role="article"]'));

          if (isFarAbove && hasArticle) {
            recycledHeights.set(pid, Math.max(400, Math.round(rect.height)));
            slot.innerHTML = '<div data-virtualized-recycled="true" style="height:' + recycledHeights.get(pid) + 'px"></div>';
          } else if (!isFarAbove && !hasArticle) {
            slot.innerHTML = '';
            slot.appendChild(renderPostElement(postData));
          }
        }
      }

      window.addEventListener('scroll', () => {
        applyVirtualization();
        const nearBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 450;
        if (nearBottom) {
          loadNextBatch();
        }
      });

      // Boot initial batch
      loadNextBatch();
    })();
  </script>
</body>
</html>`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
