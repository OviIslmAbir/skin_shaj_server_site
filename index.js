const express = require('express');
const cors = require('cors');
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb'); 
const admin = require('firebase-admin');
require('dotenv').config();

const app = express();
const port = process.env.PORT || 5000;

// ================= FIREBASE INITIALIZE =================
if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    if (!admin.apps.length) {
        admin.initializeApp({
            credential: admin.credential.cert(serviceAccount)
        });
    }
} else {
    console.warn("Firebase config is missing in .env file!");
}

// ================= MIDDLEWARE =================
app.use(cors());
app.use(express.json());

// ================= MONGODB SETUP =================
const uri = `mongodb://${process.env.DB_USER}:${process.env.DB_PASS}@ac-1vaspip-shard-00-00.maovuz9.mongodb.net:27017,ac-1vaspip-shard-00-01.maovuz9.mongodb.net:27017,ac-1vaspip-shard-00-02.maovuz9.mongodb.net:27017/${process.env.DB_NAME}?ssl=true&replicaSet=atlas-136umt-shard-0&authSource=admin&retryWrites=true&w=majority&appName=Cluster0`;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

const db = client.db("skinShajDB");
const userCollection = db.collection("users");
const productCollection = db.collection("products");
const orderCollection = db.collection("orders");


async function connectDB() {
    try {
        await client.connect();
        console.log("Successfully connected to MongoDB!");
    } catch (error) {
        console.error("MongoDB Connection Error:", error);
    }
}
connectDB();


// ================= USER ROUTES =================

app.post('/users', async (req, res) => {
    try {
        const user = req.body;
        const existingUser = await userCollection.findOne({ email: user.email });
        
        if (existingUser) {
            await userCollection.updateOne(
                { email: user.email },
                { $set: { lastLogin: new Date() } }
            );
            return res.send({ message: 'User already exists', insertedId: existingUser._id });
        }
        
        const result = await userCollection.insertOne(user);
        res.send(result);
        
    } catch (error) {
        console.error("User sync error:", error);
        res.status(500).send({ message: "User operation failed" });
    }
});

app.patch('/users/:email', async (req, res) => {
    try {
        const email = req.params.email;
        const updatedData = req.body; 
        const filter = { email: email };
        
        const updateDoc = {
            $set: {
                name: updatedData.name,
                photo: updatedData.photo
            },
        };

        const result = await userCollection.updateOne(filter, updateDoc);
        
        if (result.matchedCount === 0) {
            return res.status(404).send({ message: "User not found" });
        }
        
        res.send(result);
    } catch (error) {
        console.error("Profile update error:", error);
        res.status(500).send({ message: "Internal server error" });
    }
});

app.get('/users', async (req, res) => {
    const result = await userCollection.find().toArray();
    res.send(result);
});

app.get('/users/admin/:email', async (req, res) => {
  try {
    const email = req.params.email;

    const user = await userCollection.findOne({ email: email });
    

    res.send({ admin: user?.role === 'admin' });
  } catch (error) {
    console.error("Admin Check Error:", error);

    res.status(500).send({ admin: false, error: "Server error" });
  }
});

app.patch('/users/admin/:id', async (req, res) => {
    try {
        const id = req.params.id;
        const filter = { _id: new ObjectId(id) };
        const updateDoc = { $set: { role: 'admin' } };
        const result = await userCollection.updateOne(filter, updateDoc);
        res.send(result);
    } catch (error) {
        res.status(500).send({ message: "Role update failed" });
    }
});


app.delete('/users/:id', async (req, res) => {
    try {
        const id = req.params.id;
        const query = { _id: new ObjectId(id) };


        const user = await userCollection.findOne(query);

        if (user?.email) {
            try {
                const firebaseUser = await admin.auth().getUserByEmail(user.email);
                await admin.auth().deleteUser(firebaseUser.uid);
            } catch (firebaseErr) {
                console.log("Firebase user not found, skipping:", firebaseErr.message);
            }
        }
        const result = await userCollection.deleteOne(query); 
        res.send(result);
    } catch (error) {
        res.status(500).send({ message: "Failed to delete user" });
    }
});

// ================= PRODUCT ROUTES =================

app.get('/products', async (req, res) => {
    const { search, category, tag } = req.query;
    let query = {};
    
    if (search) {
        query.name = { $regex: search, $options: 'i' };
    }
    
    if (category) {
        query.category = category;
    }

    if (tag === 'bestseller') {
        query.isBestseller = true;
    } else if (tag === 'newArrival') {
        query.isNewArrival = true;
    }

    try {
        const result = await productCollection.find(query).toArray();
        res.send(result);
    } catch (error) {
        res.status(500).send({ message: "Error fetching products", error });
    }
});

app.get('/products/:id', async (req, res) => {
    const id = req.params.id;
    const query = { _id: new ObjectId(id) };
    const result = await productCollection.findOne(query);
    res.send(result);
});

app.post('/products', async (req, res) => {
    const product = req.body;
    if (product.price) product.price = parseFloat(product.price);
    if (product.discount_price) product.discount_price = parseFloat(product.discount_price);
    
    const result = await productCollection.insertOne(product);
    res.send(result);
});

app.patch('/products/:id', async (req, res) => {
    try {
        const id = req.params.id;
        if (!ObjectId.isValid(id)) {
            return res.status(400).send({ message: "Invalid Object ID format" });
        }
        const filter = { _id: new ObjectId(id) };
        const { _id, ...updateData } = req.body;

        if (updateData.price !== undefined) updateData.price = parseFloat(updateData.price);
        if (updateData.discount !== undefined) updateData.discount = parseFloat(updateData.discount);
        if (updateData.in_stock !== undefined) updateData.in_stock = String(updateData.in_stock) === "true";

        const updateDoc = { $set: updateData };
        const result = await productCollection.updateOne(filter, updateDoc);

        if (result.matchedCount === 0) {
            return res.status(404).send({ message: "Product not found" });
        }
        res.send({ success: true, message: "Product Updated", result });
    } catch (error) {
        res.status(500).send({ message: "Internal Server Error", error: error.message });
    }
});

app.delete('/products/:id', async (req, res) => {
    const id = req.params.id;
    const query = { _id: new ObjectId(id) };
    const result = await productCollection.deleteOne(query);
    res.send(result);
});

// ================= ORDER ROUTES =================

app.post('/orders', async (req, res) => {
    const order = req.body;
    const result = await orderCollection.insertOne(order);
    res.send(result);
});

app.get('/all-orders', async (req, res) => {
    const result = await orderCollection.find().toArray();
    res.send(result);
});

app.patch('/orders/:id', async (req, res) => {
    try {
        const id = req.params.id;
        const status = req.body.status;
        const filter = { _id: new ObjectId(id) };
        const updateDoc = { $set: { status: status } };
        const result = await orderCollection.updateOne(filter, updateDoc); 
        res.send(result);
    } catch (error) {
        res.status(500).send({ message: "Internal Server Error" });
    }
});

app.delete('/orders/:id', async (req, res) => {
    try {
        const id = req.params.id;
        const query = { _id: new ObjectId(id) };
        const result = await orderCollection.deleteOne(query); 
        res.send(result);
    } catch (error) {
        res.status(500).send({ message: "Delete failed" });
    }
});

app.get('/admin-stats', async (req, res) => {
    try {
        const totalProducts = await productCollection.countDocuments();
        const allOrders = await orderCollection.find().toArray(); 
        
        const totalSales = allOrders.reduce((sum, order) => {
            const amount = Number(order.total) || 0; 
            return sum + amount;
        }, 0);

        const totalDelivered = allOrders.filter(order => 
            order.status?.toLowerCase() === 'delivered'
        ).length;

        res.send({
            totalProducts,
            totalSales,
            totalDelivered,
            growthRate: 12.5 
        });

    } catch (error) {
        console.error("Stats Error:", error);
        res.status(500).send({ message: "Stats loading failed", error: error.message });
    }
});

// ================= ROOT ROUTE =================
app.get('/', (req, res) => {
  res.send('SkinShaj Server is Running on Vercel! 🚀');
});

// ================= LOCAL SERVER SETUP =================
if (process.env.NODE_ENV !== "production") {
    app.listen(port, () => {
      console.log(`Server listening on port ${port}`);
    });
}

// ================= EXPORT FOR VERCEL =================
module.exports = app;