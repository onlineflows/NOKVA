const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const app = express();

app.use(express.json());

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// --- 1. REGISTRATION ---
app.post('/register', async (req, res) => {
    try {
        const { telegram_id, username, full_name } = req.body;
        console.log("Register attempt for:", telegram_id);

        const { data: existingUser, error: fetchError } = await supabase
            .from('users')
            .select('*')
            .eq('telegram_id', telegram_id)
            .maybeSingle();

        if (existingUser) {
            return res.json({ status: "success", message: "exists", user: existingUser });
        }

        const onkva_id = 'ONK-' + telegram_id.toString().slice(-6);
        const referral_code = 'REF-' + Math.random().toString(36).substring(2, 8).toUpperCase();

        const { data: newUser, error: insertError } = await supabase
            .from('users')
            .insert([{ 
                onkva_id, 
                telegram_id: Number(telegram_id), 
                username: username || '', 
                full_name: full_name || '', 
                referral_code,
                points_balance: 0 
            }])
            .select().single();

        if (insertError) {
            console.error("Insert Error:", insertError);
            return res.status(500).json({ error: insertError.message });
        }
        res.json({ status: "success", user: newUser });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- 2. EARN POINTS ---
app.post('/earn', async (req, res) => {
    try {
        const { telegram_id, points, activity_code } = req.body;
        
        const { data: user, error: fetchError } = await supabase
            .from('users')
            .select('points_balance, onkva_id')
            .eq('telegram_id', telegram_id)
            .maybeSingle();

        if (!user) return res.status(404).json({ error: "User not found" });

        const newBalance = Number(user.points_balance) + Number(points);

        await supabase.from('users').update({ points_balance: newBalance }).eq('telegram_id', telegram_id);

        await supabase.from('transactions').insert([{
            onkva_id: user.onkva_id,
            source_bot_code: 'ONKVA_HUB',
            tx_type: 'EARN',
            activity_code: activity_code || 'daily',
            points_delta: Number(points),
            balance_after: newBalance
        }]);

        res.json({ status: "success", new_balance: newBalance });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

const PORT = process.env.PORT || 8080;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
