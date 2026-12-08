const ADMIN_BOT_TOKEN = process.env.ADMIN_BOT_TOKEN; // We will set this in Railway
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;     // We will set this in Railway
const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const cors = require('cors');
const app = express();

app.use(cors());
app.use(express.json());

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

// 1. REGISTER & WELCOME BONUS (200 PTS)
app.post('/register', async (req, res) => {
    const { telegram_id, username, full_name } = req.body;
    try {
        const { data: existing } = await supabase.from('users').select('*').eq('telegram_id', telegram_id).maybeSingle();
        if (existing) return res.json({ status: "success", user: existing });

        const onkva_id = 'ONK-' + telegram_id.toString().slice(-6);
        const { data: newUser, error } = await supabase.from('users').insert([{ 
            onkva_id, telegram_id, username, full_name, points_balance: 200 
        }]).select().single();

        if (error) throw error;
        res.json({ status: "success", user: newUser });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// 2. BALANCE
app.get('/balance/:telegram_id', async (req, res) => {
    const { data: user } = await supabase.from('users').select('*').eq('telegram_id', req.params.telegram_id).maybeSingle();
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json({ status: "success", balance: user.points_balance, onkva_id: user.onkva_id });
});

// 3. EARN (Daily Lock + Games)
app.post('/earn', async (req, res) => {
    const { telegram_id, points, activity_code } = req.body;
    try {
        const { data: user } = await supabase.from('users').select('*').eq('telegram_id', telegram_id).maybeSingle();
        if (!user) return res.status(404).json({ error: "User not found" });

        const today = new Date().toISOString().split('T')[0];
        // Check if they already claimed this specific action today
        const { data: existingTx } = await supabase.from('transactions')
            .select('*').eq('onkva_id', user.onkva_id).eq('activity_code', activity_code).gte('created_at', `${today}T00:00:00.000Z`).maybeSingle();

        if (existingTx) return res.json({ status: "error", message: "Already claimed today. Come back tomorrow!" });

        const newBalance = user.points_balance + points;
        await supabase.from('users').update({ points_balance: newBalance }).eq('telegram_id', telegram_id);
        await supabase.from('transactions').insert([{ onkva_id: user.onkva_id, tx_type: 'EARN', activity_code, points_delta: points, balance_after: newBalance }]);

        res.json({ status: "success", new_balance: newBalance });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// 4. AI GENERATOR (Real API Connection Placeholder)
app.post('/ai', async (req, res) => {
    const { prompt } = req.body;
    // IN THE FUTURE: Connect this to OpenAI or Gemini API here
    res.json({ status: "success", text: `ONKVA AI says: Here is a clear draft for "${prompt}". Make sure to verify your sources!` });
});

// 5. SCAM CHECKER (Real Logic)
app.post('/verify', async (req, res) => {
    const { text } = req.body;
    const flags = [];
    if (text.includes('http://')) flags.push("Unencrypted link detected.");
    if (text.includes('bit.ly') || text.includes('tinyurl')) flags.push("Shortened link detected. Be careful.");
    if (text.match(/(pay|fee|urgent)/i)) flags.push("Mentions payment or urgency. High risk.");
    
    res.json({ status: "success", risk: flags.length > 0 ? "HIGH" : "LOW", flags });
});

const PORT = process.env.PORT || 8080;
app.listen(PORT, () => console.log(`ONKVA Brain running on port ${PORT}`));

// 6. CASHOUT REQUEST ENDPOINT
app.post('/cashout', async (req, res) => {
    const { telegram_id, bank_name, account_number } = req.body;
    
    try {
        const { data: user } = await supabase.from('users').select('*').eq('telegram_id', telegram_id).maybeSingle();
        if (!user) return res.status(404).json({ error: "User not found" });

        if (user.points_balance < 10000) {
            return res.json({ status: "error", message: "Minimum cashout is 10,000 PTS." });
        }

        // Deduct points immediately
        const newBalance = user.points_balance - 10000;
        await supabase.from('users').update({ points_balance: newBalance }).eq('telegram_id', telegram_id);

        // Log the transaction
        await supabase.from('transactions').insert([{ 
            onkva_id: user.onkva_id, tx_type: 'SPEND', activity_code: 'cashout', 
            points_delta: -10000, balance_after: newBalance 
        }]);

        // Create the withdrawal request
        await supabase.from('withdrawals').insert([{
            onkva_id: user.onkva_id, telegram_id: telegram_id, 
            bank_name: bank_name, account_number: account_number,
            amount_pts: 10000, amount_naira: 1000.00
        }]);

        // --- NEW: SEND ALERT TO ADMIN BOT ---
        const ADMIN_BOT_TOKEN = process.env.ADMIN_BOT_TOKEN;
        const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;

        if (ADMIN_BOT_TOKEN && ADMIN_CHAT_ID) {
            const adminMessage = `🚨 *NEW CASHOUT REQUEST*\n\n` +
                                 `👤 User: ${user.username || 'Unknown'}\n` +
                                 `🆔 ID: ${user.onkva_id}\n` +
                                 `🏦 Bank: ${bank_name}\n` +
                                 `💳 Acct: ${account_number}\n` +
                                 `💰 Amount: ₦1,000 (10,000 PTS)\n\n` +
                                 `Approve payout via Flutterwave?`;
            
            try {
                await fetch(`https://api.telegram.org/bot${ADMIN_BOT_TOKEN}/sendMessage`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        chat_id: ADMIN_CHAT_ID,
                        text: adminMessage,
                        parse_mode: 'Markdown',
                        reply_markup: {
                            inline_keyboard: [[
                                { text: "✅ Approve", callback_data: `approve_${user.onkva_id}` },
                                { text: "❌ Reject", callback_data: `reject_${user.onkva_id}` }
                            ]]
                        }
                    })
                });
            } catch (tgError) {
                console.error("Failed to send Admin alert:", tgError);
            }
        }
        // ------------------------------------

        res.json({ status: "success", message: "Cashout request submitted to Admin for approval." });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// 8. ADMIN REJECT ENDPOINT
app.post('/admin/reject', async (req, res) => {
    const { onkva_id } = req.body;
    
    try {
        // 1. Find the pending withdrawal
        const { data: withdrawal } = await supabase.from('withdrawals')
            .select('*')
            .eq('onkva_id', onkva_id)
            .eq('status', 'PENDING')
            .maybeSingle();

        if (!withdrawal) return res.json({ status: "error", message: "No pending request found." });

        // 2. Mark as REJECTED
        await supabase.from('withdrawals')
            .update({ status: 'REJECTED' })
            .eq('id', withdrawal.id);

        // 3. Refund the points back to the user's balance
        const { data: user } = await supabase.from('users').select('*').eq('onkva_id', onkva_id).maybeSingle();
        const refundedBalance = user.points_balance + 10000;
        
        await supabase.from('users').update({ points_balance: refundedBalance }).eq('onkva_id', onkva_id);

        // 4. Log the refund
        await supabase.from('transactions').insert([{ 
            onkva_id: onkva_id, tx_type: 'EARN', activity_code: 'refund', 
            points_delta: 10000, balance_after: refundedBalance 
        }]);

        res.json({ status: "success", message: "Withdrawal rejected and points refunded." });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// 7. ADMIN APPROVAL ENDPOINT
app.post('/admin/approve', async (req, res) => {
    const { onkva_id } = req.body;
    
    try {
        // Update the status from PENDING to PAID
        const { error } = await supabase.from('withdrawals')
            .update({ status: 'PAID' })
            .eq('onkva_id', onkva_id)
            .eq('status', 'PENDING'); // Only update if it's still pending

        if (error) throw error;
        res.json({ status: "success", message: "Withdrawal marked as paid." });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// 9. MONETAG POSTBACK (Verification)
app.get('/postback', async (req, res) => {
    const { user_id, points, secret } = req.query; // Monetag will send these

    // Security: Make sure the request is actually from Monetag
    if (secret !== "YOUR_SECRET_PASSWORD") {
        return res.status(403).send("Unauthorized");
    }

    try {
        const { data: user } = await supabase.from('users').select('*').eq('telegram_id', user_id).maybeSingle();
        if (!user) return res.status(404).send("User not found");

        const newBalance = user.points_balance + Number(points);
        
        await supabase.from('users').update({ points_balance: newBalance }).eq('telegram_id', user_id);
        await supabase.from('transactions').insert([{ 
            onkva_id: user.onkva_id, tx_type: 'EARN', activity_code: 'monetag_ad', 
            points_delta: Number(points), balance_after: newBalance 
        }]);

        res.status(200).send("OK");
    } catch (err) {
        res.status(500).send("Error");
    }
});
