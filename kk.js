const axios = require('axios');
const express = require('express'); // أضفنا express لتشغيل خادم الويب لريندر

const app = express();
const PORT = process.env.PORT || 3000;

// ========== الإعدادات ==========
const ANIME_ID = '2025';
const BASE = 'https://anslayer.com/anime/public/anime-comments/';
const CLIENT_ID = 'android-app2';
const CLIENT_SECRET = '7befba6263cc14c90d2f1d6da2c5cf9b251bfbbd';
const COMMENTS_PER_PAGE = 25;        
const REPLIES_PER_REQUEST = 100;      
const DELAY_MS = 70;                 
const PARALLEL_REPLIES = 5;           

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function headers() {
    return {
        'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 11; Build/RP1A.200720.011)',
        'Client-Id': CLIENT_ID,
        'Client-Secret': CLIENT_SECRET,
        'X-Requested-With': 'com.anslayer.app',
        'Accept': 'application/json'
    };
}

async function fetchComments(animeId, page) {
    const offset = (page - 1) * COMMENTS_PER_PAGE;
    const jsonQuery = encodeURIComponent(JSON.stringify({
        anime_id: String(animeId),
        _offset: String(offset),
        _limit: String(COMMENTS_PER_PAGE)
    }));
    const url = `${BASE}get-anime-comments?json=${jsonQuery}`;
    try {
        const res = await axios.get(url, { headers: headers(), timeout: 10000 });
        return res.data?.response?.data || res.data?.data || [];
    } catch (e) {
        return [];
    }
}

async function fetchReplies(commentId, page = 1) {
    const offset = (page - 1) * REPLIES_PER_REQUEST;
    const jsonQuery = encodeURIComponent(JSON.stringify({
        anime_comment_id: String(commentId),
        _offset: String(offset),
        _limit: String(REPLIES_PER_REQUEST)
    }));
    const url = `${BASE}get-anime-comment-replies?json=${jsonQuery}`;
    try {
        const res = await axios.get(url, { headers: headers(), timeout: 10000 });
        return res.data?.response?.data || res.data?.data || [];
    } catch (e) {
        return [];
    }
}

async function asyncPool(concurrency, items, fn) {
    const results = [];
    const executing = new Set();
    for (const item of items) {
        const p = Promise.resolve().then(() => fn(item));
        results.push(p);
        executing.add(p);
        const clean = () => executing.delete(p);
        p.then(clean).catch(clean);
        if (executing.size >= concurrency) {
            await Promise.race(executing);
        }
    }
    return Promise.all(results);
}

// دالة الحلقة الرئيسية للعمل في الخلفية
async function startWorker() {
    console.log(`🚀 بدء جلب تعليقات وردود الأنمي ${ANIME_ID} بشكل لا نهائي (بدون حفظ)...\n`);
    let round = 1;

    while (true) {
        console.log(`\n🔄 الجولة ${round} - جلب التعليقات...`);
        let page = 1;
        let totalComments = 0;
        let totalReplies = 0;

        while (true) {
            const comments = await fetchComments(ANIME_ID, page);
            if (comments.length === 0) {
                console.log(`✅ انتهت التعليقات بعد ${page - 1} صفحة.`);
                break;
            }
            totalComments += comments.length;
            console.log(`📄 صفحة ${page}: ${comments.length} تعليق (إجمالي التعليقات: ${totalComments})`);

            const repliesResults = await asyncPool(PARALLEL_REPLIES, comments, async (comment) => {
                const commentId = comment.anime_comment_id || comment.comment_id;
                if (!commentId) return { commentId: '?', replies: [] };
                await sleep(DELAY_MS); 
                const replies = await fetchReplies(commentId);
                return { commentId, replies };
            });

            for (const r of repliesResults) {
                totalReplies += r.replies.length;
            }

            page++;
            await sleep(DELAY_MS * 2);
        }

        console.log(`\n🏁 اكتملت الجولة ${round}: ${totalComments} تعليق، ${totalReplies} رد.`);
        await sleep(3000);
        round++;
    }
}

// مسار خادم الويب الأساسي لإرضاء منصة Render
app.get('/', (req, res) => {
    res.send('Anslayer Worker is running successfully!');
});

// تشغيل الخادم والبدء في تنفيذ السكربت خلفياً
app.listen(PORT, () => {
    console.log(`🌐 الخادم يعمل على المنفذ ${PORT}`);
    startWorker();
});

