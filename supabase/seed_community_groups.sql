-- Optional Sample Seed Data for Community & Study Groups
-- Run this in Supabase SQL Editor after applying 202611230001_community_study_groups.sql.
-- Creates 12 realistic community groups across all categories with custom SVG cover images,
-- focus hours, tags, pinned announcements, and shared resource examples.

begin;

do $$
declare
  host_uid uuid;
  tid uuid;
  svg_code text;
  cover_uri text;
  g record;
  defs jsonb := '[
    {
      "code": "YKS27A",
      "name": "27 YKS Sayısal Maratonu",
      "desc": "Her gün düzenli TYT-AYT deneme analizi, soru hedefleri ve akşam canlı odak odaları.",
      "tone": "indigo",
      "cat": "exam",
      "vis": "public",
      "policy": "open",
      "tags": ["yks2027", "ayt", "tyt", "sayısal"],
      "goal": 1800,
      "focus_sec": 1152000,
      "ann": "Hoş geldiniz! Günlük hedefimiz en az 4 Pomodoro (100 dk). Deneme sonuçlarınızı Ortak Çalışma Alanındaki tabloda paylaşabilirsiniz.",
      "joined": true,
      "emoji": "📐",
      "c1": "#4f46e5",
      "c2": "#7c3aed"
    },
    {
      "code": "RUST26",
      "name": "Full-Stack TypeScript & Rust",
      "desc": "Sistem programlama, modern frontend mimarileri, algoritmalar ve açık kaynak geliştirme.",
      "tone": "emerald",
      "cat": "coding",
      "vis": "public",
      "policy": "open",
      "tags": ["typescript", "rust", "vue", "backend"],
      "goal": 1200,
      "focus_sec": 846000,
      "ann": "Haftalık code review ve sistem tasarımı okumaları Çarşamba 21:00 canlı odak odasında yapılıyor.",
      "joined": true,
      "emoji": "⚡",
      "c1": "#059669",
      "c2": "#0d9488"
    },
    {
      "code": "KPSS26",
      "name": "KPSS Tarih & Vatandaşlık",
      "desc": "Soru çözüm kampları, tekrar desteleri (flashcards) ve kesintisiz sabah odak seansları.",
      "tone": "amber",
      "cat": "exam",
      "vis": "public",
      "policy": "open",
      "tags": ["kpss", "tarih", "genelkültür"],
      "goal": 1500,
      "focus_sec": 694800,
      "ann": "Sabah 07:00 erken odak odası her gün aktiftir. Bilgi kartı destelerimizi Çalışma Alanından inceleyebilirsiniz.",
      "joined": false,
      "emoji": "📚",
      "c1": "#d97706",
      "c2": "#ea580c"
    },
    {
      "code": "IELTS8",
      "name": "IELTS & C1 English Speaking",
      "desc": "Akademik kelime kartları, writing şablonları ve günlük 50 dk İngilizce okuma/dinleme disiplini.",
      "tone": "indigo",
      "cat": "language",
      "vis": "public",
      "policy": "open",
      "tags": ["ielts", "english", "c1", "vocabulary"],
      "goal": 900,
      "focus_sec": 432000,
      "ann": "Her gün 25 yeni akademik kelime + 1 IELTS Writing Task 2 taslağı hedefliyoruz.",
      "joined": false,
      "emoji": "🌍",
      "c1": "#0284c7",
      "c2": "#2563eb"
    },
    {
      "code": "AIENG9",
      "name": "AI Engineering & LLM Labs",
      "desc": "Prompt mühendisliği, RAG mimarileri, agentic workflows ve makale okuma kulübü.",
      "tone": "slate",
      "cat": "coding",
      "vis": "public",
      "policy": "approval",
      "tags": ["ai", "llm", "python", "agents"],
      "goal": 1200,
      "focus_sec": 518400,
      "ann": "Onaylı katılım: Başvuru notunda şu an üzerinde çalıştığınız AI/ML projesinden kısaca bahsedin.",
      "joined": false,
      "emoji": "🤖",
      "c1": "#334155",
      "c2": "#4f46e5"
    },
    {
      "code": "TUS27X",
      "name": "TUS & Klinik Tıp Kampı",
      "desc": "Yüksek tempolu vaka çözümleri, anatomi/farmakoloji tekrarları ve gece odak odaları.",
      "tone": "rose",
      "cat": "exam",
      "vis": "public",
      "policy": "approval",
      "tags": ["tus", "tıp", "klinik"],
      "goal": 2400,
      "focus_sec": 1386000,
      "ann": "Günlük 6+ saat klinik/temel bilimler kampı. Sadece düzenli çalışma hedefi olan adaylar onaylanır.",
      "joined": false,
      "emoji": "🩺",
      "c1": "#e11d48",
      "c2": "#be123c"
    },
    {
      "code": "UIUX88",
      "name": "Minimalist UI/UX & Product Design",
      "desc": "Figma sistemleri, tipografi pratikleri, tasarım kritikleri ve portfolyo geliştirme alanı.",
      "tone": "rose",
      "cat": "design",
      "vis": "public",
      "policy": "open",
      "tags": ["uiux", "figma", "typography", "design"],
      "goal": 720,
      "focus_sec": 291600,
      "ann": "Her Cuma haftalık vaka analizi ve component library paylaşımı yapıyoruz.",
      "joined": false,
      "emoji": "🎨",
      "c1": "#db2777",
      "c2": "#9333ea"
    },
    {
      "code": "SAAS01",
      "name": "Indie Hackers & SaaS Builders",
      "desc": "Kendi ürününü çıkaran bağımsız geliştiriciler: ürün geliştirme, büyüme ve derin odak blokları.",
      "tone": "emerald",
      "cat": "business",
      "vis": "public",
      "policy": "open",
      "tags": ["saas", "indiehacker", "startup", "growth"],
      "goal": 1500,
      "focus_sec": 612000,
      "ann": "Shipping first! Haftalık ürün kilometre taşlarını Ortak Çalışma Alanındaki panoda takip ediyoruz.",
      "joined": false,
      "emoji": "🚀",
      "c1": "#16a34a",
      "c2": "#0284c7"
    },
    {
      "code": "THESIS",
      "name": "Yüksek Lisans & Doktora Tez Masası",
      "desc": "Literatür taraması, akademik yazım (LaTeX/Zotero) ve sessiz kütüphane Pomodoro seansları.",
      "tone": "slate",
      "cat": "academic",
      "vis": "public",
      "policy": "open",
      "tags": ["tez", "akademi", "makale", "araştırma"],
      "goal": 900,
      "focus_sec": 374400,
      "ann": "Her seans minimum 50 dakika kesintisiz yazım. Küçük adımlarla büyük tezler biter.",
      "joined": false,
      "emoji": "🎓",
      "c1": "#475569",
      "c2": "#1e293b"
    },
    {
      "code": "JAPNN3",
      "name": "Japonca JLPT N3-N2 Kanji Kulübü",
      "desc": "Günlük Anki/Flashcard tekrarları, dilbilgisi kalıpları ve okuma pratikleri.",
      "tone": "amber",
      "cat": "language",
      "vis": "public",
      "policy": "open",
      "tags": ["japonca", "jlpt", "kanji"],
      "goal": 600,
      "focus_sec": 216000,
      "ann": "Yeni başlayan N5-N3 desteleri Ortak Kaynaklar sekmesinde herkese açık!",
      "joined": false,
      "emoji": "⛩️",
      "c1": "#e11d48",
      "c2": "#f59e0b"
    },
    {
      "code": "FINCFA",
      "name": "Finansal Modelleme & CFA Level 1",
      "desc": "Kurumsal finans, değerleme vakaları, ekonomi ve sınav hazırlık çalışma grubu.",
      "tone": "indigo",
      "cat": "business",
      "vis": "public",
      "policy": "approval",
      "tags": ["cfa", "finans", "excel", "yatırım"],
      "goal": 1200,
      "focus_sec": 342000,
      "ann": "CFA veya SPK düzey sınavlarına hazırlanan adayların başvurularını bekliyoruz.",
      "joined": false,
      "emoji": "📈",
      "c1": "#0f766e",
      "c2": "#1d4ed8"
    },
    {
      "code": "DEEP50",
      "name": "50/10 Deep Work Sessiz Kulüp",
      "desc": "Sadece derin odaklanma kültürü: telefon yok, mazeret yok, 50 dk odak / 10 dk mola.",
      "tone": "slate",
      "cat": "general",
      "vis": "public",
      "policy": "open",
      "tags": ["deepwork", "pomodoro", "disiplin"],
      "goal": 1000,
      "focus_sec": 928800,
      "ann": "Masaya oturduğunuzda o seansta bitireceğiniz tek bir somut görevi çalışma durumunuza yazın.",
      "joined": false,
      "emoji": "🕯️",
      "c1": "#18181b",
      "c2": "#52525b"
    }
  ]'::jsonb;
begin
  select id into host_uid from auth.users limit 1;
  if host_uid is null then
    raise notice 'auth.users tablosunda kullanici bulunamadi; seed atlaniyor.';
    return;
  end if;

  perform private.ensure_profile_rows(host_uid);

  for g in select value from jsonb_array_elements(defs) loop
    if exists (select 1 from public.teams where group_code = g.value->>'code') then
      continue;
    end if;

    svg_code := format(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%%" stop-color="%s"/><stop offset="100%%" stop-color="%s"/></linearGradient></defs><rect width="120" height="120" rx="28" fill="url(#g)"/><text x="60" y="74" font-size="52" text-anchor="middle" font-family="sans-serif">%s</text></svg>',
      g.value->>'c1',
      g.value->>'c2',
      g.value->>'emoji'
    );
    cover_uri := 'data:image/svg+xml;base64,' || replace(encode(convert_to(svg_code, 'UTF8'), 'base64'), E'\n', '');

    insert into public.teams (
      name, description, owner_id, avatar_tone, avatar_url,
      visibility, join_policy, group_code, category, tags,
      max_members, weekly_focus_goal_minutes, pinned_announcement,
      member_count, total_focus_seconds
    )
    values (
      g.value->>'name',
      g.value->>'desc',
      host_uid,
      g.value->>'tone',
      cover_uri,
      g.value->>'vis',
      g.value->>'policy',
      g.value->>'code',
      g.value->>'cat',
      array(select jsonb_array_elements_text(g.value->'tags')),
      150,
      (g.value->>'goal')::integer,
      g.value->>'ann',
      case when (g.value->>'joined')::boolean then 1 else 0 end,
      (g.value->>'focus_sec')::bigint
    )
    returning id into tid;

    if (g.value->>'joined')::boolean then
      insert into public.team_members (team_id, user_id, role)
      values (tid, host_uid, 'owner')
      on conflict do nothing;

      insert into public.team_activity_events (team_id, actor_id, event_type, payload)
      values (
        tid,
        host_uid,
        'group_created',
        jsonb_build_object('name', g.value->>'name', 'category', g.value->>'cat')
      );

      insert into public.team_shared_collections (team_id, module, title, description, access_mode, shared_by)
      values (
        tid,
        case when (g.value->>'cat') = 'coding' then 'code' else 'flashcards' end,
        (g.value->>'name') || ' · Başlangıç Paketi',
        'Topluluk üyeleri için seçilmiş başlangıç çalışma kaynakları.',
        'viewer',
        host_uid
      );
    end if;
  end loop;
end $$;

commit;
