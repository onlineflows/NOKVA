const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const app = express();

app.use(express.json());

// --- CONFIGURATION ---
// You will add these environment variables in Render later
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// --- 1. REGISTRATION ENDPOINT ---
app.post('/register', async (req, res) => {
    try {
        const { telegram_id, username, full_name } = req.body;
        
        // Check if user exists
        const { data: existingUser } = await supabase
            .from('users')
            .select('*')
            .eq('telegram_id', telegram_id)
            .maybeSingle();

        if (existingUser) {
            return res.json({ status: "success", message: "User already exists", user: existingUser });
        }

        // Generate Universal ONKVA ID
        const onkva_id = 'ONK-' + telegram_id.toString().slice(-6);
        const referral_code = 'REF-' + Math.random().toString(36).substring(2, 8).toUpperCase();

        const { data: newUser, error } = await supabase
            .from('users')
            .insert([{ 
                onkva_id, 
                telegram_id, 
                username: username || '', 
                full_name: full_name || '', 
                referral_code,
                points_balance: 0 
            }])
            .select()
            .single();

        if (error) {
            console.error("Supabase Error:", error);
            return res.status(500).json({ error: error.message });
        }
        
        res.json({ status: "success", message: "User registered", user: newUser });
    } catch (err) {
        console.error("Server Error:", err);
        res.status(500).json({ error: err.message });
    }
});

// --- 2. BALANCE ENDPOINT ---
app.get('/balance/:telegram_id', async (req, res) => {
    const { telegram_id } = req.params;
    
    const { data: user, error } = await supabase
        .from('users')
        .select('points_balance, is_vip, onkva_id')
        .eq('telegram_id', telegram_id)
        .single();

    if (error || !user) return res.status(404).json({ error: "User not found" });
    res.json({ status: "success", balance: user.points_balance, is_vip: user.is_vip, onkva_id: user.onkva_id });
});

// --- 3. EARN ENDPOINT (Called when user watches an ad) ---
app.post('/earn', async (req, res) => {
    const { telegram_id, points, activity_code, source_bot_code } = req.body;
    
    // Get current balance
    const { data: user } = await supabase.from('users').select('points_balance, onkva_id').eq('telegram_id', telegram_id).single();
    if (!user) return res.status(404).json({ error: "User not found" });

    const newBalance = user.points_balance + points;

    // Update user balance
    await supabase.from('users').update({ points_balance: newBalance }).eq('telegram_id', telegram_id);

    // Log transaction in Ledger
    await supabase.from('transactions').insert([{
        onkva_id: user.onkva_id,
        source_bot_code: source_bot_code || 'ONKVA_HUB',
        tx_type: 'EARN',
        activity_code: activity_code,
        points_delta: points,
        balance_after: newBalance
    }]);

    res.json({ status: "success", new_balance: newBalance, message: `Earned ${points} points` });
});

// --- 4. SPEND ENDPOINT ---
app.post('/spend', async (req, res) => {
    const { telegram_id, points, activity_code, source_bot_code } = req.body;

    const { data: user } = await supabase.from('users').select('points_balance, onkva_id').eq('telegram_id', telegram_id).single();
    if (!user) return res.status(404).json({ error: "User not found" });

    if (user.points_balance < points) {
        return res.status(400).json({ error: "Insufficient points" });
    }

    const newBalance = user.points_balance - points;

    await supabase.from('users').update({ points_balance: newBalance }).eq('telegram_id', telegram_id);

    await supabase.from('transactions').insert([{
        onkva_id: user.onkva_id,
        source_bot_code: source_bot_code || 'ONKVA_HUB',
        tx_type: 'SPEND',
        activity_code: activity_code,
        points_delta: -points,
        balance_after: newBalance
    }]);

    res.json({ status: "success", new_balance: newBalance, message: `Spent ${points} points` });
});

// --- SERVER START ---
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`ONKVA Central Brain running on port ${PORT}`);
});
